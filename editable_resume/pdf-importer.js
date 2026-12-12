/**
 * Rich PDF Resume Importer & Visual Style Profiler
 *
 * Extracts not only text from PDF resumes via PDF.js, but also:
 *  - Inline formatting: bold, italic (font + skew matrix), underline (vector strokes/rects), hyperlinks (spatial annotations)
 *  - Visual geometry: vector bullet discs, section divider rules, margins, column splits, bullet indents, text alignment
 *  - Visual design profile: font family, color palette (accent/heading/body/rule), font sizes & ratios, line height, spacing
 *  - Per-section layout fidelity: paragraph sections (Summary), bulleted vs plain skills, inline pipe vs split 2-column headers,
 *    bullet-only sections (Achievements), underlined vs plain project titles.
 *
 * Exposes window.PDFResumeImporter = { importPDF(arrayBuffer), extractRichDocument(arrayBuffer), parseRichDocument(doc) }
 */
(function (global) {
  "use strict";

  // =========================================================================
  // 1. MATRIX & COLOR UTILITIES
  // =========================================================================

  function multiplyMatrix(m1, m2) {
    return [
      m1[0] * m2[0] + m1[2] * m2[1],
      m1[1] * m2[0] + m1[3] * m2[1],
      m1[0] * m2[2] + m1[2] * m2[3],
      m1[1] * m2[2] + m1[3] * m2[3],
      m1[0] * m2[4] + m1[2] * m2[5] + m1[4],
      m1[1] * m2[4] + m1[3] * m2[5] + m1[5]
    ];
  }

  function applyMatrix(m, x, y) {
    return [
      m[0] * x + m[2] * y + m[4],
      m[1] * x + m[3] * y + m[5]
    ];
  }

  function clampByte(n) {
    return Math.max(0, Math.min(255, Math.round(n)));
  }

  function rgbToHex(r, g, b) {
    return (
      "#" +
      clampByte(r).toString(16).padStart(2, "0") +
      clampByte(g).toString(16).padStart(2, "0") +
      clampByte(b).toString(16).padStart(2, "0")
    ).toLowerCase();
  }

  function parsePdfColorOp(op, args, OPS) {
    if (!args || args.length === 0) return null;

    // PDF.js 3.x frequently passes a single CSS hex string like "#1a56db" for setFillRGBColor / setStrokeRGBColor
    if (typeof args[0] === "string") {
      const s = args[0].trim();
      if (/^#[0-9a-fA-F]{6}$/.test(s)) return s.toLowerCase();
      if (/^#[0-9a-fA-F]{3}$/.test(s)) {
        return ("#" + s[1] + s[1] + s[2] + s[2] + s[3] + s[3]).toLowerCase();
      }
      const m = s.match(/rgba?\(\s*([\d.]+)\s*,\s*([\d.]+)\s*,\s*([\d.]+)/i);
      if (m) return rgbToHex(parseFloat(m[1]), parseFloat(m[2]), parseFloat(m[3]));
      return null;
    }

    if (op === OPS.setFillGray || op === OPS.setStrokeGray) {
      const g = Number(args[0]);
      if (isNaN(g)) return null;
      const v = g <= 1 ? g * 255 : g;
      return rgbToHex(v, v, v);
    }

    if (op === OPS.setFillRGBColor || op === OPS.setStrokeRGBColor) {
      let r = Number(args[0]), g = Number(args[1]), b = Number(args[2]);
      if (args[0] && typeof args[0] === "object" && args[0].length >= 3) {
        r = Number(args[0][0]); g = Number(args[0][1]); b = Number(args[0][2]);
      }
      if (isNaN(r) || isNaN(g) || isNaN(b)) return null;
      // PDF.js 3.x passes Uint8ClampedArray (0..255) or normalized floats (0..1)
      const isNormalized =
        r >= 0 && g >= 0 && b >= 0 &&
        r <= 1 && g <= 1 && b <= 1 &&
        ((r > 0 && r < 1) || (g > 0 && g < 1) || (b > 0 && b < 1) || (r === 1 && g === 1 && b === 1 && !(args[0] instanceof Uint8ClampedArray)));
      if (isNormalized) {
        return rgbToHex(r * 255, g * 255, b * 255);
      }
      return rgbToHex(r, g, b);
    }

    if (op === OPS.setFillCMYKColor || op === OPS.setStrokeCMYKColor) {
      const c = Number(args[0]) || 0;
      const m = Number(args[1]) || 0;
      const y = Number(args[2]) || 0;
      const k = Number(args[3]) || 0;
      const r = 255 * (1 - c) * (1 - k);
      const g = 255 * (1 - m) * (1 - k);
      const b = 255 * (1 - y) * (1 - k);
      return rgbToHex(r, g, b);
    }

    return null;
  }

  function isWhiteOrNearWhite(hex) {
    if (!hex || hex.length !== 7) return false;
    const r = parseInt(hex.slice(1, 3), 16);
    const g = parseInt(hex.slice(3, 5), 16);
    const b = parseInt(hex.slice(5, 7), 16);
    return r >= 245 && g >= 245 && b >= 245;
  }

  function isChromaticColor(hex) {
    if (!hex || hex.length !== 7) return false;
    const r = parseInt(hex.slice(1, 3), 16);
    const g = parseInt(hex.slice(3, 5), 16);
    const b = parseInt(hex.slice(5, 7), 16);
    const max = Math.max(r, g, b);
    const min = Math.min(r, g, b);
    return (max - min) >= 28 && !isWhiteOrNearWhite(hex);
  }

  // =========================================================================
  // 2. FONT CLASSIFICATION & RAW DESCRIPTOR FALLBACK
  // =========================================================================

  /**
   * Some Chrome/Skia PDFs encode variable fonts (e.g. Inter) as Type3 fonts whose
   * PDF.js FontFaceObject may omit the /FontDescriptor /FontName or /FontWeight.
   * We scan uncompressed /FontDescriptor dictionaries in the raw PDF buffer as a
   * lightweight secondary metadata source if needed.
   */
  function scanRawPdfFontHints(arrayBuffer) {
    const hints = [];
    try {
      const bytes = new Uint8Array(arrayBuffer);
      // Decode as latin1 (1:1 byte-to-char mapping, fast even on multi-MB PDFs)
      const chunkLen = 65536;
      let raw = "";
      for (let i = 0; i < bytes.length; i += chunkLen) {
        raw += String.fromCharCode.apply(null, bytes.subarray(i, i + chunkLen));
      }
      const descRegex = /\/Type\s*\/FontDescriptor[\s\S]{0,600}?>>/g;
      let m;
      while ((m = descRegex.exec(raw)) !== null) {
        const block = m[0];
        const nameM = block.match(/\/FontName\s*\/([^\s/<>\[\]()]+)/);
        const famM = block.match(/\/FontFamily\s*\(([^)]+)\)/);
        const wtM = block.match(/\/FontWeight\s*(\d+)/);
        const stemM = block.match(/\/StemV\s*([\d.]+)/);
        const itM = block.match(/\/ItalicAngle\s*([-\d.]+)/);
        const flagsM = block.match(/\/Flags\s*(\d+)/);
        hints.push({
          fontName: nameM ? nameM[1] : "",
          fontFamily: famM ? famM[1] : "",
          weight: wtM ? parseInt(wtM[1], 10) : null,
          stemV: stemM ? parseFloat(stemM[1]) : null,
          italicAngle: itM ? parseFloat(itM[1]) : 0,
          flags: flagsM ? parseInt(flagsM[1], 10) : 0
        });
      }
    } catch (e) {
      // Non-fatal fallback
    }
    return hints;
  }

  function classifyFontInfo(fontName, fontObj, styleObj, rawHints) {
    let realName = "";
    let isBold = false;
    let isItalic = false;
    let isIconFont = false;
    let fontWeight = 400;

    if (fontObj) {
      realName = String(fontObj.name || fontObj.fallbackName || "");
      if (fontObj.bold || fontObj.black) {
        isBold = true;
        fontWeight = fontObj.black ? 800 : 700;
      }
      if (fontObj.italic) {
        isItalic = true;
      }
    }

    // Strip subset prefix (e.g. "AAAAAA+Inter-Regular_Bold" -> "Inter-Regular_Bold")
    const cleanName = realName.replace(/^[A-Z]{6}\+/, "");
    const lower = cleanName.toLowerCase();
    const styleFamily = ((styleObj && styleObj.fontFamily) || "").toLowerCase();

    // Check raw PDF FontDescriptor hints matching this exact font name (handles Type3 fonts cleanly)
    if (rawHints && rawHints.length > 0 && realName) {
      const matched = rawHints.find(h =>
        h.fontName === realName ||
        h.fontName.replace(/^[A-Z]{6}\+/, "") === cleanName
      );
      if (matched) {
        if (matched.weight !== null) {
          fontWeight = matched.weight;
          if (matched.weight >= 600) isBold = true;
          else if (matched.weight <= 500) isBold = false;
        }
        if (matched.italicAngle && Math.abs(matched.italicAngle) >= 3) {
          isItalic = true;
        }
        if (matched.flags && (matched.flags & 64)) {
          isItalic = true;
        }
      }
    }

    // Name-based bold detection (covers Standard, Google Docs, Word, LaTeX Computer Modern, Carlito, etc.)
    // Note: "Medium" (500) is intentionally excluded from bold so Inter-Medium isn't falsely bolded.
    if (!isBold && /(bold|heavy|black|demi|semibold|extrabold|ultrabold|cmbx|sfbx|bx\d|\bbd\b|[-_]b$|[-_]bd\b)/i.test(cleanName)) {
      isBold = true;
      fontWeight = Math.max(fontWeight, 700);
    }
    // Name-based italic detection
    if (!isItalic && /(italic|oblique|slant|cmti|cmmi|sfti|ti\d|\bit\b|[-_]i$|[-_]it\b)/i.test(cleanName)) {
      isItalic = true;
    }

    // Icon / Symbol font detection
    if (/(fontawesome|fa-|wingdings|webdings|zapfdingbats|symbol|icomoon|material\s*icons|glyphicons|cmsy)/i.test(cleanName)) {
      isIconFont = true;
    }

    // Determine closest editor font class
    let editorFont = null;
    if (!isIconFont) {
      const combined = lower + " " + styleFamily;
      if (/playfair/i.test(combined)) {
        editorFont = "font-playfair";
      } else if (/(times|georgia|garamond|cambria|palatino|baskerville|bookman|century|didot|bodoni|charter|minion|merriweather|lora|crimson|cmr\d|sfrm|cmbx|cmti|cmss\b|serif)/i.test(combined) && !/sans/i.test(combined)) {
        editorFont = "font-times";
      } else if (/(fira\s*code|courier|consolas|menlo|monaco|jetbrains|inconsolata|source\s*code|mono)/i.test(combined)) {
        editorFont = "font-fira";
      } else if (/inter/i.test(combined)) {
        editorFont = "font-inter";
      } else if (/outfit/i.test(combined)) {
        editorFont = "font-outfit";
      } else if (/roboto/i.test(combined)) {
        editorFont = "font-roboto";
      } else if (/(arial|helvetica|calibri|carlito|crlt|segoe|open\s*sans|lato|montserrat|source\s*sans|sans)/i.test(combined)) {
        editorFont = "font-arial";
      }
    }

    return {
      loadedName: fontName,
      realName: cleanName || fontName,
      isBold,
      isItalic,
      isIconFont,
      fontWeight,
      editorFont,
      isType3: !!(fontObj && fontObj.isType3Font)
    };
  }

  // =========================================================================
  // 3. OPERATOR LIST GRAPHICS & TEXT COLOR EXTRACTOR
  // =========================================================================

  function extractPageGraphicsAndTextOps(opList, pageWidth, pageHeight) {
    const OPS = global.pdfjsLib.OPS;
    const textSamples = [];
    const horizontalLines = [];
    const vectorBullets = [];

    const stateStack = [];
    let state = {
      ctm: [1, 0, 0, 1, 0, 0],
      fillColor: "#000000",
      strokeColor: "#000000",
      lineWidth: 1,
      fontName: "",
      fontSize: 10,
      textRenderingMode: 0,
      textMatrix: [1, 0, 0, 1, 0, 0],
      textLineMatrix: [1, 0, 0, 1, 0, 0],
      leading: 0
    };

    function cloneState(s) {
      return {
        ctm: s.ctm.slice(),
        fillColor: s.fillColor,
        strokeColor: s.strokeColor,
        lineWidth: s.lineWidth,
        fontName: s.fontName,
        fontSize: s.fontSize,
        textRenderingMode: s.textRenderingMode,
        textMatrix: s.textMatrix.slice(),
        textLineMatrix: s.textLineMatrix.slice(),
        leading: s.leading
      };
    }

    let pendingPath = null; // { points: [[x,y], ...], hasCurves: bool, isRect: bool }

    function collectPathFromConstruct(pathOps, coords) {
      const points = [];
      let hasCurves = false;
      let isRect = false;
      let ci = 0;

      if (!pathOps || !coords) return null;

      for (let i = 0; i < pathOps.length; i++) {
        const pop = pathOps[i];
        if (pop === OPS.moveTo || pop === OPS.lineTo) {
          points.push(applyMatrix(state.ctm, coords[ci], coords[ci + 1]));
          ci += 2;
        } else if (pop === OPS.curveTo) {
          hasCurves = true;
          points.push(applyMatrix(state.ctm, coords[ci], coords[ci + 1]));
          points.push(applyMatrix(state.ctm, coords[ci + 2], coords[ci + 3]));
          points.push(applyMatrix(state.ctm, coords[ci + 4], coords[ci + 5]));
          ci += 6;
        } else if (pop === OPS.curveTo2 || pop === OPS.curveTo3) {
          hasCurves = true;
          points.push(applyMatrix(state.ctm, coords[ci], coords[ci + 1]));
          points.push(applyMatrix(state.ctm, coords[ci + 2], coords[ci + 3]));
          ci += 4;
        } else if (pop === OPS.rectangle) {
          isRect = true;
          const x = coords[ci], y = coords[ci + 1], w = coords[ci + 2], h = coords[ci + 3];
          ci += 4;
          points.push(applyMatrix(state.ctm, x, y));
          points.push(applyMatrix(state.ctm, x + w, y));
          points.push(applyMatrix(state.ctm, x + w, y + h));
          points.push(applyMatrix(state.ctm, x, y + h));
        } else if (pop === OPS.closePath) {
          // no coords
        }
      }
      return points.length > 0 ? { points, hasCurves, isRect } : null;
    }

    function commitPath(isFill, isStroke) {
      if (!pendingPath || pendingPath.points.length === 0) {
        pendingPath = null;
        return;
      }
      const color = isFill ? state.fillColor : state.strokeColor;
      if (!color || isWhiteOrNearWhite(color)) {
        pendingPath = null;
        return;
      }

      let x1 = Infinity, y1 = Infinity, x2 = -Infinity, y2 = -Infinity;
      for (let i = 0; i < pendingPath.points.length; i++) {
        const pt = pendingPath.points[i];
        if (pt[0] < x1) x1 = pt[0];
        if (pt[1] < y1) y1 = pt[1];
        if (pt[0] > x2) x2 = pt[0];
        if (pt[1] > y2) y2 = pt[1];
      }

      const w = x2 - x1;
      const h = y2 - y1;
      const scaleFactor = Math.hypot(state.ctm[0], state.ctm[1]) || 1;
      const effectiveH = isStroke && !isFill ? Math.max(h, state.lineWidth * scaleFactor) : h;

      // Ignore full-page background rectangles
      const isPageBg = w > pageWidth * 0.92 && h > pageHeight * 0.92;
      if (!isPageBg) {
        // Horizontal line (underline or section divider)
        if (w >= 6 && effectiveH <= 4.0 && w >= effectiveH * 3.5) {
          horizontalLines.push({
            x1,
            x2,
            y: (y1 + y2) / 2,
            y1,
            y2,
            w,
            thickness: Math.max(0.5, effectiveH),
            color
          });
        }
        // Small filled disc or square bullet (e.g., Chrome CSS list-style-type: disc)
        else if (isFill && w >= 1.0 && w <= 8.5 && h >= 1.0 && h <= 8.5) {
          const aspect = w / (h || 1);
          if (aspect >= 0.45 && aspect <= 2.2) {
            vectorBullets.push({
              cx: (x1 + x2) / 2,
              cy: (y1 + y2) / 2,
              x1,
              x2,
              y1,
              y2,
              w,
              h,
              color,
              isCircle: pendingPath.hasCurves
            });
          }
        }
      }

      pendingPath = null;
    }

    const fnArray = opList.fnArray;
    const argsArray = opList.argsArray;

    for (let i = 0; i < fnArray.length; i++) {
      const op = fnArray[i];
      const args = argsArray[i];

      switch (op) {
        case OPS.save:
          stateStack.push(cloneState(state));
          break;
        case OPS.restore:
          if (stateStack.length > 0) state = stateStack.pop();
          break;
        case OPS.transform:
          if (args && args.length >= 6) {
            state.ctm = multiplyMatrix(state.ctm, args);
          }
          break;
        case OPS.paintFormXObjectBegin:
          stateStack.push(cloneState(state));
          if (args && args[0] && args[0].length >= 6) {
            state.ctm = multiplyMatrix(state.ctm, args[0]);
          }
          break;
        case OPS.paintFormXObjectEnd:
          if (stateStack.length > 0) state = stateStack.pop();
          break;
        case OPS.setLineWidth:
          if (args && args.length > 0) state.lineWidth = Number(args[0]) || 1;
          break;
        case OPS.setFillRGBColor:
        case OPS.setFillGray:
        case OPS.setFillCMYKColor: {
          const c = parsePdfColorOp(op, args, OPS);
          if (c) state.fillColor = c;
          break;
        }
        case OPS.setStrokeRGBColor:
        case OPS.setStrokeGray:
        case OPS.setStrokeCMYKColor: {
          const c = parsePdfColorOp(op, args, OPS);
          if (c) state.strokeColor = c;
          break;
        }
        case OPS.setFont:
          if (args && args.length >= 2) {
            state.fontName = args[0] || "";
            state.fontSize = Number(args[1]) || 10;
          }
          break;
        case OPS.setTextRenderingMode:
          if (args && args.length > 0) state.textRenderingMode = Number(args[0]) || 0;
          break;
        case OPS.setLeading:
          if (args && args.length > 0) state.leading = Number(args[0]) || 0;
          break;
        case OPS.beginText:
          state.textMatrix = [1, 0, 0, 1, 0, 0];
          state.textLineMatrix = [1, 0, 0, 1, 0, 0];
          break;
        case OPS.endText:
          break;
        case OPS.setTextMatrix:
          if (args && args.length >= 6) {
            state.textMatrix = args.slice(0, 6);
            state.textLineMatrix = args.slice(0, 6);
          }
          break;
        case OPS.moveText:
          if (args && args.length >= 2) {
            const tm = [1, 0, 0, 1, args[0], args[1]];
            state.textLineMatrix = multiplyMatrix(state.textLineMatrix, tm);
            state.textMatrix = state.textLineMatrix.slice();
          }
          break;
        case OPS.setLeadingMoveText:
          if (args && args.length >= 2) {
            state.leading = -args[1];
            const tm = [1, 0, 0, 1, args[0], args[1]];
            state.textLineMatrix = multiplyMatrix(state.textLineMatrix, tm);
            state.textMatrix = state.textLineMatrix.slice();
          }
          break;
        case OPS.nextLine: {
          const tm = [1, 0, 0, 1, 0, -state.leading];
          state.textLineMatrix = multiplyMatrix(state.textLineMatrix, tm);
          state.textMatrix = state.textLineMatrix.slice();
          break;
        }
        case OPS.showText:
        case OPS.showSpacedText: {
          const m = multiplyMatrix(state.ctm, state.textMatrix);
          textSamples.push({
            x: m[4],
            y: m[5],
            color: state.fillColor,
            fontName: state.fontName,
            renderingMode: state.textRenderingMode
          });
          break;
        }
        case OPS.constructPath:
          if (args && args.length >= 2) {
            pendingPath = collectPathFromConstruct(args[0], args[1]);
          }
          break;
        case OPS.fill:
        case OPS.eoFill:
          commitPath(true, false);
          break;
        case OPS.stroke:
        case OPS.closeStroke:
          commitPath(false, true);
          break;
        case OPS.fillStroke:
        case OPS.eoFillStroke:
        case OPS.closeFillStroke:
        case OPS.closeEOFillStroke:
          commitPath(true, true);
          break;
        case OPS.endPath:
          pendingPath = null;
          break;
      }
    }

    return { textSamples, horizontalLines, vectorBullets };
  }

  // =========================================================================
  // 4. RICH PAGE EXTRACTION (RUNS -> LINES -> COLUMNS)
  // =========================================================================

  // FontAwesome Private Use Area codepoints -> semantic icon tags
  const ICON_CODEPOINT_MAP = {
    0xf095: "phone",
    0xf879: "phone",
    0x2709: "email",
    0xf0e0: "email",
    0xf08c: "linkedin",
    0xf0e1: "linkedin",
    0xf09b: "github",
    0xf113: "github",
    0xf092: "github",
    0xf121: "leetcode",
    0xf5fc: "leetcode",
    0xf681: "hackerrank",
    0xf5f7: "hackerrank",
    0xf3c5: "location",
    0xf041: "location",
    0xf0ac: "website",
    0xf0c1: "website"
  };

  const TEXT_BULLET_REGEX = /^[\u2022\u25cf\u25aa\u25e6\u25a0\u2726\u2043\u2713\u27a2\u27a4\u25b8\u25b9\u25cb\u2023\u2219\u00b7]/;

  function normalizeTextChars(str) {
    return String(str || "")
      .replace(/\u00a0/g, " ")
      .replace(/[\u2010\u2011\u00ad\u2212]/g, "-")
      .replace(/[\u2018\u2019]/g, "'")
      .replace(/[\u201c\u201d]/g, '"')
      .replace(/\ufb01/g, "fi")
      .replace(/\ufb02/g, "fl")
      .replace(/\ufb00/g, "ff")
      .replace(/\ufb03/g, "ffi")
      .replace(/\ufb04/g, "ffl");
  }

  function isPuaOrIconString(str) {
    const trimmed = str.trim();
    if (!trimmed) return false;
    let iconCount = 0;
    for (let i = 0; i < trimmed.length; i++) {
      const code = trimmed.charCodeAt(i);
      if ((code >= 0xe000 && code <= 0xf8ff) || code === 0x2709 || code === 0x260e || code === 0x2706) {
        iconCount++;
      }
    }
    return iconCount > 0 && iconCount === trimmed.length;
  }

  function detectIconKind(str) {
    for (let i = 0; i < str.length; i++) {
      const code = str.charCodeAt(i);
      if (ICON_CODEPOINT_MAP[code]) return ICON_CODEPOINT_MAP[code];
    }
    return "icon";
  }

  function findBestTextSample(x, y, fontName, textSamples) {
    let best = null;
    let bestScore = Infinity;

    for (let i = 0; i < textSamples.length; i++) {
      const s = textSamples[i];
      const dy = Math.abs(s.y - y);
      if (dy > 5.0) continue;
      const dx = Math.abs(s.x - x);
      if (dx > 25.0) continue;
      const fontPenalty = (fontName && s.fontName && s.fontName !== fontName) ? 10 : 0;
      const score = dy * 3 + dx * 0.5 + fontPenalty;
      if (score < bestScore) {
        bestScore = score;
        best = s;
        if (score < 0.8) break;
      }
    }

    // Secondary relaxed pass on same Y band & same fontName (for multi-glyph runs drawn with a single showText)
    if (!best) {
      for (let i = 0; i < textSamples.length; i++) {
        const s = textSamples[i];
        const dy = Math.abs(s.y - y);
        if (dy > 3.5) continue;
        if (fontName && s.fontName === fontName) {
          const dx = Math.abs(s.x - x);
          if (dx < bestScore) {
            bestScore = dx;
            best = s;
          }
        }
      }
    }

    return best;
  }

  function findLinkForRun(x, y, width, height, linkAnnots) {
    if (!linkAnnots || linkAnnots.length === 0) return null;
    const rx1 = x;
    const rx2 = x + Math.max(width, 2);
    const rMidX = (rx1 + rx2) / 2;
    const rMidY = y + height * 0.35;

    for (let i = 0; i < linkAnnots.length; i++) {
      const a = linkAnnots[i];
      if (rMidX >= a.x1 - 3 && rMidX <= a.x2 + 3 && rMidY >= a.y1 - 3 && rMidY <= a.y2 + 4) {
        return a.url;
      }
    }
    return null;
  }

  function isRunUnderlined(x, y, width, fontSize, horizontalLines, pageContentWidth) {
    if (!horizontalLines || horizontalLines.length === 0 || width <= 0.5) return false;
    const rx1 = x;
    const rx2 = x + width;
    const rMidX = (rx1 + rx2) / 2;

    for (let i = 0; i < horizontalLines.length; i++) {
      const ln = horizontalLines[i];
      // Wide full-width rules (>= 70% of content width) are section dividers, NOT underlines
      if (ln.w >= pageContentWidth * 0.7) continue;
      // Underline sits slightly below baseline (0.2pt to ~4.5pt below y)
      const dyBelow = y - ln.y;
      if (dyBelow < -1.0 || dyBelow > Math.max(4.5, fontSize * 0.45)) continue;
      // Check horizontal overlap
      const overlap = Math.min(rx2, ln.x2) - Math.max(rx1, ln.x1);
      if (overlap >= Math.min(width, ln.w) * 0.5 || (rMidX >= ln.x1 - 1.5 && rMidX <= ln.x2 + 1.5)) {
        return true;
      }
    }
    return false;
  }

  async function extractRichDocument(fileOrArrayBuffer) {
    const arrayBuffer =
      fileOrArrayBuffer instanceof ArrayBuffer
        ? fileOrArrayBuffer
        : await fileOrArrayBuffer.arrayBuffer();

    // Clone buffer slice so PDF.js worker transfer doesn't detach our raw descriptor scan copy
    const rawCopy = arrayBuffer.slice(0);
    const rawFontHints = scanRawPdfFontHints(rawCopy);

    const pdf = await global.pdfjsLib.getDocument({ data: arrayBuffer }).promise;
    const pages = [];
    const allLinkUrls = [];

    for (let p = 1; p <= pdf.numPages; p++) {
      const page = await pdf.getPage(p);
      const view = page.view || [0, 0, 595, 842];
      const pageWidth = view[2] - view[0];
      const pageHeight = view[3] - view[1];

      // 1. Operator list MUST run first so PDF.js populates page.commonObjs and page.objs with fonts
      const opList = await page.getOperatorList();
      const { textSamples, horizontalLines, vectorBullets } = extractPageGraphicsAndTextOps(
        opList,
        pageWidth,
        pageHeight
      );

      // 2. Text content & link annotations
      const textContent = await page.getTextContent();
      let linkAnnots = [];
      try {
        const annotations = await page.getAnnotations();
        (annotations || []).forEach(annot => {
          const url = annot.url || annot.unsafeUrl;
          if (url) {
            allLinkUrls.push(url);
            if (annot.rect && annot.rect.length === 4) {
              linkAnnots.push({
                x1: Math.min(annot.rect[0], annot.rect[2]),
                y1: Math.min(annot.rect[1], annot.rect[3]),
                x2: Math.max(annot.rect[0], annot.rect[2]),
                y2: Math.max(annot.rect[1], annot.rect[3]),
                url
              });
            }
          }
        });
      } catch (e) {
        // Non-fatal
      }

      // 3. Resolve font metadata map
      const fontCache = {};
      function getFontInfo(fontName) {
        if (!fontName) {
          return { loadedName: "", realName: "", isBold: false, isItalic: false, isIconFont: false, fontWeight: 400, editorFont: null };
        }
        if (fontCache[fontName]) return fontCache[fontName];
        let fontObj = null;
        try {
          if (page.commonObjs && page.commonObjs.has(fontName)) {
            fontObj = page.commonObjs.get(fontName);
          } else if (page.objs && page.objs.has(fontName)) {
            fontObj = page.objs.get(fontName);
          }
        } catch (e) {
          // Ignore unresolved font errors
        }
        const styleObj = textContent.styles ? textContent.styles[fontName] : null;
        const info = classifyFontInfo(fontName, fontObj, styleObj, rawFontHints);
        fontCache[fontName] = info;
        return info;
      }

      // Estimate content bounds on page (used to distinguish section dividers vs underlines)
      let contentMinX = pageWidth, contentMaxX = 0, contentMinY = pageHeight, contentMaxY = 0;
      const rawItems = textContent.items || [];
      for (let i = 0; i < rawItems.length; i++) {
        const it = rawItems[i];
        if (!it.str || !it.str.trim()) continue;
        const x = it.transform[4];
        const y = it.transform[5];
        const w = it.width || 0;
        const h = it.height || Math.hypot(it.transform[0], it.transform[1]) || 10;
        if (x < contentMinX) contentMinX = x;
        if (x + w > contentMaxX) contentMaxX = x + w;
        if (y < contentMinY) contentMinY = y;
        if (y + h > contentMaxY) contentMaxY = y + h;
      }
      if (contentMaxX <= contentMinX) {
        contentMinX = 36;
        contentMaxX = pageWidth - 36;
      }
      const pageContentWidth = contentMaxX - contentMinX;

      // 4. Build enriched runs
      const runs = [];
      for (let i = 0; i < rawItems.length; i++) {
        const it = rawItems[i];
        if (!it.str) continue;
        const str = normalizeTextChars(it.str);
        if (str.length === 0) continue;

        const m = it.transform; // [a, b, c, d, e, f]
        const x = m[4];
        const y = m[5];
        const fontSize = Math.hypot(m[0], m[1]) || Math.hypot(m[2], m[3]) || it.height || 10;
        const width = it.width || 0;
        const height = it.height || fontSize;

        // Detect synthetic oblique/italic skew in transform matrix:
        // In PDF user space, upright text has (a,b) perpendicular to (c,d) => dot product a*c + b*d === 0.
        // Skewed/oblique text has non-zero cos(angle) between basis vectors.
        const denom = (m[0] * m[0] + m[1] * m[1]) || 1;
        const skewRatio = Math.abs((m[0] * m[2] + m[1] * m[3]) / denom);
        const isSkewItalic = skewRatio > 0.08;

        const fInfo = getFontInfo(it.fontName);
        const sample = findBestTextSample(x, y, it.fontName, textSamples);
        const isRenderBold = sample && sample.renderingMode === 2;
        const isIcon = fInfo.isIconFont || isPuaOrIconString(str);
        const iconKind = isIcon ? detectIconKind(str) : null;
        const color = (sample && sample.color) || "#000000";
        const linkUrl = findLinkForRun(x, y, width, height, linkAnnots);
        const isUnderline = !isIcon && str.trim().length > 0 && isRunUnderlined(x, y, width, fontSize, horizontalLines, pageContentWidth);

        runs.push({
          str,
          x,
          y,
          width,
          height,
          fontSize,
          fontName: it.fontName || "",
          fontInfo: fInfo,
          isBold: fInfo.isBold || isRenderBold,
          isItalic: fInfo.isItalic || isSkewItalic,
          isUnderline,
          isIcon,
          iconKind,
          color,
          linkUrl
        });
      }

      // 5. Group runs into visual lines (by Y coordinate descending)
      const lineGroups = [];
      for (let i = 0; i < runs.length; i++) {
        const r = runs[i];
        // Ignore pure whitespace runs unless they carry width inside a line
        if (!r.str.trim() && r.width < 1) continue;

        let targetGroup = null;
        let bestDy = Infinity;
        for (let g = 0; g < lineGroups.length; g++) {
          const grp = lineGroups[g];
          const thresh = Math.max(2.6, Math.min(grp.fontSize, r.fontSize) * 0.42);
          const dy = Math.abs(grp.y - r.y);
          if (dy <= thresh && dy < bestDy) {
            bestDy = dy;
            targetGroup = grp;
          }
        }
        if (targetGroup) {
          targetGroup.runs.push(r);
          // Weighted running average Y (prefer non-icon runs)
          if (!r.isIcon && r.str.trim()) {
            targetGroup.ySum += r.y;
            targetGroup.yCount += 1;
            targetGroup.y = targetGroup.ySum / targetGroup.yCount;
          }
        } else {
          lineGroups.push({
            y: r.y,
            ySum: r.y,
            yCount: 1,
            fontSize: r.fontSize,
            runs: [r]
          });
        }
      }

      // Sort lines strictly top-to-bottom (descending PDF Y)
      lineGroups.sort((a, b) => b.y - a.y);

      // 6. Build structured Visual Lines with column segments, inline styles, bullets, and rules
      const visualLines = [];
      for (let g = 0; g < lineGroups.length; g++) {
        const grp = lineGroups[g];
        grp.runs.sort((a, b) => a.x - b.x);

        // Compute dominant fontSize for this line (weighted by visible character count)
        let sizeWeightTotal = 0;
        let sizeSum = 0;
        let boldChars = 0, italicChars = 0, underlineChars = 0, totalTextChars = 0;
        const colorCounts = {};
        const iconsOnLine = [];

        grp.runs.forEach(r => {
          if (r.isIcon) {
            iconsOnLine.push({ x: r.x, kind: r.iconKind, color: r.color });
            return;
          }
          const t = r.str.replace(/\s+/g, "");
          if (!t.length) return;
          const len = t.length;
          sizeSum += r.fontSize * len;
          sizeWeightTotal += len;
          totalTextChars += len;
          if (r.isBold) boldChars += len;
          if (r.isItalic) italicChars += len;
          if (r.isUnderline) underlineChars += len;
          colorCounts[r.color] = (colorCounts[r.color] || 0) + len;
        });

        if (totalTextChars === 0) continue;

        const lineFontSize = sizeWeightTotal > 0 ? sizeSum / sizeWeightTotal : grp.fontSize;
        const dominantColor = Object.keys(colorCounts).sort((a, b) => colorCounts[b] - colorCounts[a])[0] || "#000000";

        // Build column segments from non-icon runs, inserting spaces or column breaks based on exact X gaps
        const textRuns = grp.runs.filter(r => !r.isIcon);
        const columns = [];
        let curCol = { runs: [], xMin: Infinity, xMax: -Infinity };

        for (let k = 0; k < textRuns.length; k++) {
          const r = textRuns[k];
          if (curCol.runs.length === 0) {
            // Skip leading pure whitespace
            if (!r.str.trim()) continue;
            curCol.xMin = r.x;
            curCol.xMax = r.x + r.width;
            curCol.runs.push({
              text: r.str,
              bold: r.isBold,
              italic: r.isItalic,
              underline: r.isUnderline,
              color: r.color,
              linkUrl: r.linkUrl,
              x: r.x,
              width: r.width,
              fontSize: r.fontSize
            });
          } else {
            const prev = curCol.runs[curCol.runs.length - 1];
            const prevEnd = prev.x + prev.width;
            const gap = r.x - prevEnd;
            const refFontSize = Math.min(prev.fontSize, r.fontSize) || lineFontSize;

            // Column split threshold: large horizontal gap (e.g. left Title ... right Date)
            const colGapThresh = Math.max(24, refFontSize * 2.5);
            // Word space threshold: gap clearly larger than kerning
            const spaceGapThresh = Math.max(1.2, refFontSize * 0.14);

            // Check if previous run is a standalone bullet glyph (don't treat bullet indent as a 2-column split!)
            const prevIsOnlyBullet = curCol.runs.length === 1 && TEXT_BULLET_REGEX.test(prev.text.trim()) && prev.text.trim().length <= 2;

            if (gap > colGapThresh && !prevIsOnlyBullet && r.str.trim()) {
              columns.push(curCol);
              curCol = {
                xMin: r.x,
                xMax: r.x + r.width,
                runs: [{
                  text: r.str,
                  bold: r.isBold,
                  italic: r.isItalic,
                  underline: r.isUnderline,
                  color: r.color,
                  linkUrl: r.linkUrl,
                  x: r.x,
                  width: r.width,
                  fontSize: r.fontSize
                }]
              };
            } else {
              // Skip redundant pure-space run if gap will already add a space or prev ends with space
              if (!r.str.trim()) {
                if (!prev.text.endsWith(" ")) {
                  curCol.runs.push({
                    text: " ",
                    bold: prev.bold && r.isBold,
                    italic: prev.italic && r.isItalic,
                    underline: prev.underline && r.isUnderline,
                    color: prev.color,
                    linkUrl: prev.linkUrl === r.linkUrl ? prev.linkUrl : null,
                    x: r.x,
                    width: r.width,
                    fontSize: r.fontSize
                  });
                }
                curCol.xMax = Math.max(curCol.xMax, r.x + r.width);
                continue;
              }

              // Insert space if there is a visible word gap and neither side already has a space
              const needSpace =
                gap > spaceGapThresh &&
                !prev.text.endsWith(" ") &&
                !r.str.startsWith(" ");

              if (needSpace) {
                // Attach space with shared style if both sides share bold/italic/underline/link so spans stay contiguous!
                curCol.runs.push({
                  text: " ",
                  bold: prev.bold && r.isBold,
                  italic: prev.italic && r.isItalic,
                  underline: prev.underline && r.isUnderline,
                  color: prev.color,
                  linkUrl: prev.linkUrl && prev.linkUrl === r.linkUrl ? prev.linkUrl : null,
                  x: prevEnd,
                  width: Math.max(0, gap),
                  fontSize: refFontSize
                });
              }

              curCol.runs.push({
                text: r.str,
                bold: r.isBold,
                italic: r.isItalic,
                underline: r.isUnderline,
                color: r.color,
                linkUrl: r.linkUrl,
                x: r.x,
                width: r.width,
                fontSize: r.fontSize
              });
              curCol.xMax = Math.max(curCol.xMax, r.x + r.width);
            }
          }
        }
        if (curCol.runs.length > 0) columns.push(curCol);
        if (columns.length === 0) continue;

        // Clean plain text per column
        columns.forEach(col => {
          col.plain = col.runs.map(x => x.text).join("").replace(/\s+/g, " ").trim();
        });

        const lineXMin = columns[0].xMin;
        const lineXMax = columns[columns.length - 1].xMax;
        const fullPlain = columns.map(c => c.plain).join("\t");

        // Check for text bullet at start of first column
        let hasTextBullet = false;
        let bulletChar = null;
        let textStartX = lineXMin;
        const firstColPlain = columns[0].plain;
        const bulletMatch = firstColPlain.match(/^([\u2022\u25cf\u25aa\u25e6\u25a0\u2726\u2043\u2713\u27a2\u27a4\u25b8\u25b9\u25cb\u2023\u2219])\s*/);
        if (bulletMatch) {
          // Don't mistake a contact row bullet separator like "• anubhav@..." or single bullet for a list bullet unless at start
          hasTextBullet = true;
          bulletChar = bulletMatch[1];
          // Measure where the text AFTER the bullet begins
          for (let ri = 0; ri < columns[0].runs.length; ri++) {
            const rt = columns[0].runs[ri].text.trim();
            if (rt && !TEXT_BULLET_REGEX.test(rt)) {
              textStartX = columns[0].runs[ri].x;
              break;
            }
          }
        } else if (/^[-–]\s+\S/.test(firstColPlain) && lineXMin > contentMinX + 4) {
          hasTextBullet = true;
          bulletChar = "-";
        }

        // Check for vector bullet disc/square sitting to the left of this line
        let hasVectorBullet = false;
        for (let b = 0; b < vectorBullets.length; b++) {
          const vb = vectorBullets[b];
          const verticalOk = vb.cy >= grp.y - 2.0 && vb.cy <= grp.y + lineFontSize * 1.15;
          const horizOk = vb.cx < lineXMin && (lineXMin - vb.cx) <= 28;
          if (verticalOk && horizOk) {
            hasVectorBullet = true;
            bulletChar = vb.isCircle ? "disc" : "square";
            break;
          }
        }

        // Check for wide horizontal divider rule directly below or above this line
        let hasRuleBelow = null;
        let hasRuleBelowIdx = -1;
        let hasRuleAbove = null;
        let hasRuleAboveIdx = -1;
        for (let h = 0; h < horizontalLines.length; h++) {
          const hl = horizontalLines[h];
          if (hl.w < pageContentWidth * 0.45) continue;
          const belowDist = grp.y - hl.y;
          if (belowDist >= 0.5 && belowDist <= Math.max(10, lineFontSize * 0.9)) {
            hasRuleBelow = { color: hl.color, thickness: hl.thickness, width: hl.w };
            hasRuleBelowIdx = h;
          }
          const aboveDist = hl.y - (grp.y + lineFontSize);
          if (aboveDist >= -2 && aboveDist <= Math.max(10, lineFontSize * 0.9)) {
            hasRuleAbove = { color: hl.color, thickness: hl.thickness, width: hl.w };
            hasRuleAboveIdx = h;
          }
        }

        visualLines.push({
          page: p,
          y: grp.y,
          xMin: lineXMin,
          xMax: lineXMax,
          textStartX,
          fontSize: lineFontSize,
          isBold: totalTextChars > 0 && boldChars / totalTextChars >= 0.72,
          isItalic: totalTextChars > 0 && italicChars / totalTextChars >= 0.72,
          isUnderline: totalTextChars > 0 && underlineChars / totalTextChars >= 0.72,
          hasMixedBold: boldChars > 0 && boldChars < totalTextChars * 0.92,
          color: dominantColor,
          hasTextBullet,
          hasVectorBullet,
          hasBullet: hasTextBullet || hasVectorBullet,
          bulletChar,
          hasRuleBelow,
          hasRuleBelowIdx,
          hasRuleAbove,
          hasRuleAboveIdx,
          icons: iconsOnLine,
          columns,
          plain: fullPlain,
          rawRuns: grp.runs
        });
      }

      // Disambiguate shared divider rules: if a horizontal rule is ALREADY the bottom border
      // of the immediately preceding line (e.g. "PROJECTS" bottom border), do NOT also treat
      // that same rule as a top border of the first content line beneath it!
      for (let li = 1; li < visualLines.length; li++) {
        const prevLine = visualLines[li - 1];
        const curLine = visualLines[li];
        if (
          curLine.hasRuleAboveIdx !== -1 &&
          curLine.hasRuleAboveIdx === prevLine.hasRuleBelowIdx &&
          !curLine.hasRuleBelow
        ) {
          curLine.hasRuleAbove = null;
          curLine.hasRuleAboveIdx = -1;
        }
      }

      pages.push({
        pageNumber: p,
        width: pageWidth,
        height: pageHeight,
        contentMinX,
        contentMaxX,
        contentMinY,
        contentMaxY,
        contentWidth: pageContentWidth,
        lines: visualLines,
        horizontalLines,
        vectorBullets,
        linkAnnots,
        fontCache
      });
    }

    return { pages, allLinkUrls };
  }

  // =========================================================================
  // 5. RUNS-TO-MARKDOWN CONVERTER (WITH SMART BASELINE SUBTRACTION)
  // =========================================================================

  /**
   * Strips leading bullet glyph from a column's runs (returns a new array of runs).
   */
  function stripLeadingBulletRuns(runs) {
    const out = [];
    let stripped = false;
    for (let i = 0; i < runs.length; i++) {
      const r = runs[i];
      if (!stripped) {
        const t = r.text;
        if (!t.trim()) continue;
        const m = t.match(/^\s*([\u2022\u25cf\u25aa\u25e6\u25a0\u2726\u2043\u2713\u27a2\u27a4\u25b8\u25b9\u25cb\u2023\u2219]|[-–](?=\s))\s*(.*)$/);
        if (m) {
          stripped = true;
          if (m[2]) {
            out.push({ ...r, text: m[2] });
          }
          continue;
        } else {
          stripped = true;
        }
      }
      out.push(r);
    }
    return out;
  }

  /**
   * Converts an array of styled runs into clean Markdown (**bold**, *italic*, ~underline~, [text](url)).
   * Subtracts container baseline styling (e.g. bold titles, italic subtitles) so inputs stay clean
   * while preserving every piece of inline formatting that differs from the container's baseline.
   */
  function runsToMarkdown(runs, baseline) {
    const base = Object.assign({ bold: false, italic: false, underline: false, includeLinks: true }, baseline || {});
    if (!runs || runs.length === 0) return "";

    // Merge consecutive runs that share identical effective formatting
    const merged = [];
    for (let i = 0; i < runs.length; i++) {
      const r = runs[i];
      if (!r.text) continue;
      const effBold = r.bold && !base.bold;
      const effItalic = r.italic && !base.italic;
      const effUnderline = r.underline && !base.underline;
      const effLink = base.includeLinks && r.linkUrl ? r.linkUrl : null;

      // Collapse repeated internal spaces inside run
      const text = r.text.replace(/[ \t]+/g, " ");
      const prev = merged[merged.length - 1];

      if (
        prev &&
        prev.bold === effBold &&
        prev.italic === effItalic &&
        prev.underline === effUnderline &&
        prev.linkUrl === effLink
      ) {
        // Avoid double space at join
        if (prev.text.endsWith(" ") && text.startsWith(" ")) {
          prev.text += text.slice(1);
        } else {
          prev.text += text;
        }
      } else {
        merged.push({
          text,
          bold: effBold,
          italic: effItalic,
          underline: effUnderline,
          linkUrl: effLink
        });
      }
    }

    // Bridge whitespace-only unstyled gaps between two identically styled runs
    // e.g. [bold "by"] + [plain " "] + [bold "30%"] => [bold "by 30%"]
    const bridged = [];
    for (let i = 0; i < merged.length; i++) {
      const cur = merged[i];
      const prev = bridged[bridged.length - 1];
      const next = merged[i + 1];
      if (
        prev &&
        next &&
        /^\s+$/.test(cur.text) &&
        prev.bold === next.bold &&
        prev.italic === next.italic &&
        prev.underline === next.underline &&
        prev.linkUrl === next.linkUrl
      ) {
        prev.text += " ";
        continue;
      }
      if (
        prev &&
        prev.bold === cur.bold &&
        prev.italic === cur.italic &&
        prev.underline === cur.underline &&
        prev.linkUrl === cur.linkUrl
      ) {
        if (prev.text.endsWith(" ") && cur.text.startsWith(" ")) {
          prev.text += cur.text.slice(1);
        } else {
          prev.text += cur.text;
        }
      } else {
        bridged.push({ ...cur });
      }
    }

    // Format each segment, keeping leading/trailing whitespace OUTSIDE markdown markers
    let out = "";
    for (let i = 0; i < bridged.length; i++) {
      const seg = bridged[i];
      const m = seg.text.match(/^(\s*)([\s\S]*?)(\s*)$/);
      const lead = m ? m[1] : "";
      let core = m ? m[2] : seg.text;
      const trail = m ? m[3] : "";

      if (!core) {
        out += seg.text;
        continue;
      }

      if (seg.underline) core = `~${core}~`;
      if (seg.italic) core = `*${core}*`;
      if (seg.bold) core = `**${core}**`;
      if (seg.linkUrl && !/^mailto:/i.test(seg.linkUrl)) {
        core = `[${core}](${seg.linkUrl})`;
      }

      out += lead + core + trail;
    }

    let result = out
      .replace(/[ \t]{2,}/g, " ")
      .replace(/\s+([.,;:!?])(?=\s|$)/g, (match, p) => p)
      .trim();

    // Clean accidental mid-word bold bleeds from Google Docs / Word PDFs:
    // 1. Bold label after ':' bleeding 1-5 chars into the next word ("**Algorithms: Ac**tive" -> "**Algorithms:** Active")
    result = result.replace(/\*\*([^*]+:)\s+([A-Za-z]{1,6})\*\*([a-z]+)/g, "**$1** $2$3");
    // 2. Stray partial-word bolding at start of a word ("**Mode**l" -> "Model")
    result = result.replace(/(^|\s)\*\*([A-Za-z]{1,5})\*\*([a-z]+)/g, "$1$2$3");

    return result;
  }

  /**
   * Smartly joins two wrapped markdown lines:
   *  - Preserves compound hyphens ("false-" + "positive" -> "false-positive")
   *  - Merges bold/italic/underline spans that wrapped across a line break
   *    ("handle **20+**" + "**dynamic edge cases**" -> "handle **20+ dynamic edge cases**")
   */
  function joinWrappedMarkdown(prevMd, nextMd) {
    if (!prevMd) return nextMd || "";
    if (!nextMd) return prevMd;

    const p = prevMd.trimEnd();
    const n = nextMd.trimStart();
    if (!n) return p;

    // Check plain-ending for hyphen wrap (strip trailing markdown markers temporarily)
    const pPlain = p.replace(/(\*\*|\*|~)+$/, "");
    const nPlain = n.replace(/^(\*\*|\*|~)+/, "");
    const isHyphenWrap = /[A-Za-z0-9]-$/.test(pPlain) && /^[a-z]/.test(nPlain);

    const glue = isHyphenWrap ? "" : " ";

    // Merge wrapped bold spans: "...**" + "**..."
    if (p.endsWith("**") && n.startsWith("**")) {
      return p.slice(0, -2) + glue + n.slice(2);
    }
    // Merge wrapped italic spans: "...*" + "*..." (but not "**")
    if (p.endsWith("*") && !p.endsWith("**") && n.startsWith("*") && !n.startsWith("**")) {
      return p.slice(0, -1) + glue + n.slice(1);
    }
    // Merge wrapped underline spans: "...~" + "~..."
    if (p.endsWith("~") && n.startsWith("~")) {
      return p.slice(0, -1) + glue + n.slice(1);
    }

    return p + glue + n;
  }

  /**
   * Parenthesis/bracket-aware comma splitter so "AWS (S3, EC2)" stays a single skill tag!
   */
  function splitSkillsSmart(str) {
    const tags = [];
    let current = "";
    let parenDepth = 0;
    let bracketDepth = 0;

    for (let i = 0; i < str.length; i++) {
      const ch = str[i];
      if (ch === "(") parenDepth++;
      else if (ch === ")" && parenDepth > 0) parenDepth--;
      else if (ch === "[") bracketDepth++;
      else if (ch === "]" && bracketDepth > 0) bracketDepth--;

      if (ch === "," && parenDepth === 0 && bracketDepth === 0) {
        const t = current.trim();
        if (t) tags.push(t);
        current = "";
      } else {
        current += ch;
      }
    }
    const last = current.trim();
    if (last) tags.push(last);
    return tags;
  }

  // =========================================================================
  // 6. SEMANTIC PARSER + VISUAL STYLE PROFILER
  // =========================================================================

  const KNOWN_SECTION_HEADERS = [
    "EDUCATION", "ACADEMIC BACKGROUND", "ACADEMIC QUALIFICATIONS",
    "EXPERIENCE", "WORK EXPERIENCE", "PROFESSIONAL EXPERIENCE", "EMPLOYMENT", "EMPLOYMENT HISTORY", "WORK HISTORY", "PREVIOUS EXPERIENCE", "INTERNSHIPS", "CAREER HISTORY",
    "PROJECTS", "FEATURED PROJECTS", "KEY PROJECTS", "PERSONAL PROJECTS", "ACADEMIC PROJECTS", "PROJECT EXPERIENCE", "SELECTED PROJECTS", "NOTABLE PROJECTS",
    "SKILLS", "TECHNICAL SKILLS", "CORE SKILLS", "SKILL SET", "SKILLS & TECHNOLOGIES", "CORE COMPETENCIES", "TECHNOLOGIES", "COMPETENCIES",
    "SUMMARY", "PROFESSIONAL SUMMARY", "EXECUTIVE SUMMARY", "CAREER SUMMARY", "PROFILE", "OBJECTIVE", "CAREER OBJECTIVE", "ABOUT ME", "ABOUT",
    "ACHIEVEMENTS", "ACHIEVEMENTS & LEADERSHIP", "HONORS & AWARDS", "AWARDS & HONORS", "AWARDS", "HONORS", "ACCOMPLISHMENTS",
    "CERTIFICATIONS", "CERTIFICATES", "LICENSES & CERTIFICATIONS", "COURSES & CERTIFICATIONS", "COURSES", "TRAINING",
    "EXTRACURRICULAR", "EXTRACURRICULARS", "EXTRACURRICULAR ACTIVITIES", "LEADERSHIP", "LEADERSHIP & ACTIVITIES", "ACTIVITIES", "POSITIONS OF RESPONSIBILITY",
    "PUBLICATIONS", "RESEARCH", "PATENTS", "VOLUNTEERING", "VOLUNTEER EXPERIENCE", "COMMUNITY", "OPEN SOURCE", "HACKATHONS",
    "INTERESTS", "HOBBIES", "LANGUAGES", "ORGANIZATIONS", "INITIATIVES", "AI/ML INITIATIVES", "REFERENCES"
  ];

  const KNOWN_HEADERS_NORM = KNOWN_SECTION_HEADERS.map(h => h.toUpperCase().replace(/[^A-Z]/g, ""));

  const DATE_RANGE_REGEX = /(?:(?:Jan(?:uary)?|Feb(?:ruary)?|Mar(?:ch)?|Apr(?:il)?|May|Jun(?:e)?|Jul(?:y)?|Aug(?:ust)?|Sep(?:t(?:ember)?)?|Oct(?:ober)?|Nov(?:ember)?|Dec(?:ember)?)\s+\d{4}|\b\d{1,2}[\/\s]+\d{4}|\b(?:19|20)\d{2})\s*[-–—]\s*(?:(?:Jan(?:uary)?|Feb(?:ruary)?|Mar(?:ch)?|Apr(?:il)?|May|Jun(?:e)?|Jul(?:y)?|Aug(?:ust)?|Sep(?:t(?:ember)?)?|Oct(?:ober)?|Nov(?:ember)?|Dec(?:ember)?)\s+\d{4}|\b\d{1,2}[\/\s]+\d{4}|\b(?:19|20)\d{2}|\bpresent\b|\bongoing\b|\bcurrent\b|\bnow\b)/i;

  const EMAIL_REGEX = /[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/;
  const PHONE_REGEX = /(?:\(?\+?\d{1,3}\)?[\s.-]?)?(?:\(?\d{2,5}\)?[\s.-]?){2,4}\d{2,5}/;

  function median(nums) {
    if (!nums || nums.length === 0) return 0;
    const sorted = nums.slice().sort((a, b) => a - b);
    const mid = Math.floor(sorted.length / 2);
    return sorted.length % 2 === 0 ? (sorted[mid - 1] + sorted[mid]) / 2 : sorted[mid];
  }

  function isLikelySectionHeader(line, bodyFontSize, candidateNameNorm, contentMinX) {
    if (!line || line.hasBullet) return false;
    if (line.columns.length > 1) return false;

    const text = line.columns[0].plain.trim();
    if (text.length < 3 || text.length > 42) return false;
    if (EMAIL_REGEX.test(text) || /https?:\/\/|linkedin\.com|github\.com/i.test(text)) return false;
    if (DATE_RANGE_REGEX.test(text)) return false;
    if (/[.!?;:|]/.test(text)) return false;
    if (/\d/.test(text)) return false;

    const norm = text.toUpperCase().replace(/[^A-Z]/g, "");
    if (!norm || norm.length < 3) return false;
    if (candidateNameNorm && (norm === candidateNameNorm || candidateNameNorm.includes(norm) && norm.length > 5)) {
      return false;
    }

    const exactKnown = KNOWN_HEADERS_NORM.includes(norm);
    const partialKnown = KNOWN_HEADERS_NORM.some(kh => kh.length >= 6 && (norm === kh || norm.endsWith(kh) || norm.startsWith(kh)));

    const isLarger = line.fontSize >= bodyFontSize * 1.07;
    const isAllCaps = text === text.toUpperCase() && /[A-Z]{3,}/.test(text);
    const hasRule = !!(line.hasRuleBelow || line.hasRuleAbove);
    const isColoredAccent = isChromaticColor(line.color);
    const isLeftAligned = line.xMin <= contentMinX + 18;

    // Strong match: exact known header AND at least one visual header cue (or standalone line)
    if (exactKnown) {
      return isLeftAligned || hasRule || isLarger || line.isBold || isAllCaps || isColoredAccent;
    }

    // Partial known header (e.g. "Achievements & Leadership", "Featured Projects")
    if (partialKnown && (line.isBold || isLarger || hasRule || isAllCaps || isColoredAccent)) {
      const forbidden = /\b(university|school|college|developer|engineer|intern|manager|analyst|architect|consultant|gurugram|india|hyderabad|pune|noida|bangalore)\b/i;
      if (!forbidden.test(text)) return true;
    }

    // Unknown custom section header with strong visual cues (rule below/above OR larger+bold ALL CAPS)
    // Never mistake an underlined item/project title (underline matches text width, not full divider) for a section header
    if (!line.isUnderline && ((hasRule && (line.isBold || isLarger || isAllCaps)) || (isAllCaps && line.isBold && isLarger && text.split(/\s+/).length <= 4))) {
      const forbidden = /\b(university|school|college|developer|engineer|intern|manager|analyst|architect|consultant|gurugram|india|hyderabad|pune|noida|bangalore)\b/i;
      if (!forbidden.test(text)) return true;
    }

    return false;
  }

  function normalizeSectionId(secName, idx, usedIds) {
    const norm = secName.toLowerCase().replace(/[^a-z]/g, "");
    let id = "";
    if (norm.includes("summary") || norm.includes("profile") || norm.includes("objective") || norm.includes("aboutme")) {
      id = "summary";
    } else if (norm.includes("skill") || norm.includes("competenc") || norm.includes("technolog")) {
      id = "skills";
    } else if (norm.includes("experience") || norm.includes("employment") || norm.includes("workhistory") || norm.includes("internship")) {
      id = "experience";
    } else if (norm.includes("project")) {
      id = "projects";
    } else if (norm.includes("education") || norm.includes("academic")) {
      id = "education";
    } else if (norm.includes("certif") || norm.includes("license")) {
      id = "certifications";
    } else if (norm.includes("achiev") || norm.includes("award") || norm.includes("honor") || norm.includes("extra") || norm.includes("leader") || norm.includes("activit")) {
      id = "extracurricular";
    } else {
      id = "sec_" + norm.slice(0, 18) + "_" + idx;
    }

    let finalId = id;
    let c = 1;
    while (usedIds.has(finalId)) {
      finalId = id + "_" + c++;
    }
    usedIds.add(finalId);
    return finalId;
  }

  function parseHeaderAndContacts(headerLines, allLinkUrls, pageWidth) {
    const personal = {
      name: "",
      location: "",
      phone: "",
      email: "",
      linkedin: { username: "", url: "" },
      github: { username: "", url: "" },
      leetcode: { username: "", url: "" },
      hackerrank: { username: "", url: "" },
      customLinks: []
    };

    const headerStyle = {
      align: "center",
      nameUppercase: false,
      nameColor: "#000000",
      nameFontSizePt: 20,
      locationPosition: "separate", // "separate" | "inline"
      contactSeparator: " • ",
      contactIcons: false,
      contactUnderline: false,
      contactFontSizePt: 9.5,
      contactColor: "#000000",
      iconColor: "#000000",
      contactOrder: [] // preserves original visual order (e.g. ["location","email","phone","linkedin","github"])
    };

    if (!headerLines || headerLines.length === 0) {
      return { personal, headerStyle };
    }

    // 1. Identify Name line (largest font size among first 2 lines)
    let nameLineIdx = 0;
    if (headerLines.length > 1 && headerLines[1].fontSize > headerLines[0].fontSize * 1.15) {
      nameLineIdx = 1;
    }
    const nameLine = headerLines[nameLineIdx];
    personal.name = nameLine.columns.map(c => c.plain).join(" ").trim();
    headerStyle.nameFontSizePt = nameLine.fontSize;
    headerStyle.nameColor = nameLine.color || "#000000";
    headerStyle.nameUppercase = personal.name === personal.name.toUpperCase() && /[A-Z]/.test(personal.name);

    const nameCenter = (nameLine.xMin + nameLine.xMax) / 2;
    headerStyle.align = Math.abs(nameCenter - pageWidth / 2) <= pageWidth * 0.14 ? "center" : "left";

    // Collect contact lines
    const contactLines = headerLines.filter((_, idx) => idx !== nameLineIdx);
    let hasPipe = false;
    let hasBulletSep = false;
    let hasIcons = false;
    let hasUnderlinedContacts = false;
    const contactSizes = [];
    const contactColors = [];
    const iconColors = [];

    // Pre-collect URLs from PDF annotations by domain as fallback for matching displayed usernames
    const urlByPlatform = {};
    (allLinkUrls || []).forEach(u => {
      const lu = u.toLowerCase();
      if (lu.startsWith("mailto:")) urlByPlatform.email = u.slice(7).trim();
      else if (lu.includes("linkedin.com")) urlByPlatform.linkedin = u;
      else if (lu.includes("github.com")) urlByPlatform.github = u;
      else if (lu.includes("leetcode.com")) urlByPlatform.leetcode = u;
      else if (lu.includes("hackerrank.com") || lu.includes("hackerearth.com")) urlByPlatform.hackerrank = u;
    });

    for (let i = 0; i < contactLines.length; i++) {
      const line = contactLines[i];
      if (line.icons && line.icons.length > 0) {
        hasIcons = true;
        line.icons.forEach(ic => {
          if (ic.color) iconColors.push(ic.color);
        });
      }

      const plain = line.columns.map(c => c.plain).join(" • ").trim();
      if (!plain) continue;

      // Check if standalone location line (e.g. "Gurugram, Haryana") — no email, phone, pipe, bullet, or URL
      const hasContactSep = /[|•]/.test(plain);
      const isPureLocation =
        !hasContactSep &&
        !EMAIL_REGEX.test(plain) &&
        !/(linkedin|github|leetcode|hackerrank|http)/i.test(plain) &&
        !(/\d{7,}/.test(plain.replace(/\D/g, ""))) &&
        plain.length <= 65 &&
        !personal.location &&
        line.icons.length === 0;

      if (isPureLocation) {
        personal.location = plain;
        headerStyle.locationPosition = "separate";
        continue;
      }

      contactSizes.push(line.fontSize);
      contactColors.push(line.color);
      if (line.isUnderline || line.rawRuns.some(r => !r.isIcon && r.isUnderline)) {
        hasUnderlinedContacts = true;
      }

      if (plain.includes("|")) hasPipe = true;
      if (plain.includes("•")) hasBulletSep = true;

      // Split line's runs into contact tokens using separators (| or •) and associate nearby icons + linkUrls
      const tokens = [];
      let curTok = { text: "", linkUrl: null, iconKind: null, xMin: Infinity };

      const orderedRuns = line.rawRuns.slice().sort((a, b) => a.x - b.x);
      let pendingIconKind = null;

      for (let ri = 0; ri < orderedRuns.length; ri++) {
        const r = orderedRuns[ri];
        if (r.isIcon) {
          pendingIconKind = r.iconKind || "icon";
          continue;
        }
        // Split run text on | or •
        const parts = r.str.split(/(\s*[|•]\s*)/);
        for (let pi = 0; pi < parts.length; pi++) {
          const part = parts[pi];
          if (!part) continue;
          if (/^\s*[|•]\s*$/.test(part)) {
            if (curTok.text.trim()) tokens.push(curTok);
            curTok = { text: "", linkUrl: null, iconKind: null, xMin: Infinity };
            pendingIconKind = null;
          } else {
            if (!curTok.iconKind && pendingIconKind) {
              curTok.iconKind = pendingIconKind;
              pendingIconKind = null;
            }
            if (!curTok.linkUrl && r.linkUrl) curTok.linkUrl = r.linkUrl;
            // Insert space if needed between adjacent runs within the same token
            if (curTok.text && !curTok.text.endsWith(" ") && !part.startsWith(" ")) {
              const prevRun = orderedRuns[ri - 1];
              if (prevRun && !prevRun.isIcon && (r.x - (prevRun.x + prevRun.width)) > Math.max(1.2, r.fontSize * 0.14)) {
                curTok.text += " ";
              }
            }
            curTok.text += part;
            if (r.x < curTok.xMin) curTok.xMin = r.x;
          }
        }
      }
      if (curTok.text.trim()) tokens.push(curTok);

      // Classify each contact token
      tokens.forEach(tok => {
        const txt = tok.text.replace(/\s+/g, " ").trim();
        if (!txt) return;
        const lowerTxt = txt.toLowerCase();
        const url = tok.linkUrl || "";
        const lowerUrl = url.toLowerCase();

        // 1. Email
        if (EMAIL_REGEX.test(txt) || lowerUrl.startsWith("mailto:") || tok.iconKind === "email") {
          const em = txt.match(EMAIL_REGEX);
          personal.email = em ? em[0] : (lowerUrl.startsWith("mailto:") ? url.slice(7) : txt);
          if (!headerStyle.contactOrder.includes("email")) headerStyle.contactOrder.push("email");
          return;
        }

        // 2. LinkedIn
        if (lowerUrl.includes("linkedin.com") || lowerTxt.includes("linkedin.com") || tok.iconKind === "linkedin") {
          const cleanLabel = txt.replace(/^linkedin:\s*/i, "").trim();
          const finalUrl = url || (/^https?:\/\//i.test(cleanLabel) ? cleanLabel : (lowerTxt.includes("linkedin.com") ? "https://" + cleanLabel : (urlByPlatform.linkedin || "")));
          personal.linkedin = { username: cleanLabel, url: finalUrl };
          if (!headerStyle.contactOrder.includes("linkedin")) headerStyle.contactOrder.push("linkedin");
          return;
        }

        // 3. GitHub
        if (lowerUrl.includes("github.com") || lowerTxt.includes("github.com") || tok.iconKind === "github") {
          const cleanLabel = txt.replace(/^github:\s*/i, "").trim();
          const finalUrl = url || (/^https?:\/\//i.test(cleanLabel) ? cleanLabel : (lowerTxt.includes("github.com") ? "https://" + cleanLabel : (urlByPlatform.github || "")));
          personal.github = { username: cleanLabel, url: finalUrl };
          if (!headerStyle.contactOrder.includes("github")) headerStyle.contactOrder.push("github");
          return;
        }

        // 4. LeetCode
        if (lowerUrl.includes("leetcode.com") || lowerTxt.includes("leetcode.com") || tok.iconKind === "leetcode") {
          const cleanLabel = txt.replace(/^leetcode:\s*/i, "").trim();
          const finalUrl = url || (/^https?:\/\//i.test(cleanLabel) ? cleanLabel : (lowerTxt.includes("leetcode.com") ? "https://" + cleanLabel : (urlByPlatform.leetcode || "")));
          personal.leetcode = { username: cleanLabel, url: finalUrl };
          if (!headerStyle.contactOrder.includes("leetcode")) headerStyle.contactOrder.push("leetcode");
          return;
        }

        // 5. HackerRank / HackerEarth
        if (lowerUrl.includes("hackerrank.com") || lowerUrl.includes("hackerearth.com") || lowerTxt.includes("hackerrank") || tok.iconKind === "hackerrank") {
          const cleanLabel = txt.replace(/^hackerrank:\s*/i, "").trim();
          const finalUrl = url || (/^https?:\/\//i.test(cleanLabel) ? cleanLabel : (urlByPlatform.hackerrank || ""));
          personal.hackerrank = { username: cleanLabel, url: finalUrl };
          if (!headerStyle.contactOrder.includes("hackerrank")) headerStyle.contactOrder.push("hackerrank");
          return;
        }

        // 6. Phone number
        const digitsOnly = txt.replace(/\D/g, "");
        if ((digitsOnly.length >= 8 && digitsOnly.length <= 15 && PHONE_REGEX.test(txt)) || tok.iconKind === "phone") {
          personal.phone = txt.replace(/^phone:\s*/i, "").trim();
          if (!headerStyle.contactOrder.includes("phone")) headerStyle.contactOrder.push("phone");
          return;
        }

        // 7. Inline Location (e.g. "Gurugram, India")
        if (!personal.location && (txt.includes(",") || tok.iconKind === "location") && digitsOnly.length < 7 && !lowerTxt.includes("http")) {
          personal.location = txt.replace(/^location:\s*/i, "").trim();
          headerStyle.locationPosition = "inline";
          if (!headerStyle.contactOrder.includes("location")) headerStyle.contactOrder.push("location");
          return;
        }

        // 8. Any other link/portfolio
        if (url && !lowerUrl.startsWith("mailto:")) {
          personal.customLinks.push({ label: txt, url });
        }
      });
    }

    // Fill email from annotation if missed
    if (!personal.email && urlByPlatform.email) {
      personal.email = urlByPlatform.email;
    }

    headerStyle.contactSeparator = hasPipe && !hasBulletSep ? " | " : " • ";
    headerStyle.contactIcons = hasIcons;
    headerStyle.contactUnderline = hasUnderlinedContacts;
    if (contactSizes.length > 0) headerStyle.contactFontSizePt = median(contactSizes);
    if (contactColors.length > 0) headerStyle.contactColor = contactColors[0];
    if (iconColors.length > 0) headerStyle.iconColor = iconColors[0];

    return { personal, headerStyle };
  }

  /**
   * Parses a Skills / Technical Skills section while preserving:
   *  - Whether skill rows were bulleted (e.g. FDE Resume) or non-bulleted (e.g. Aug 2026 Resume)
   *  - Parenthetical groups inside comma lists (e.g. "AWS (S3, EC2)")
   *  - Bold/italic formatting inside categories and tags
   */
  function parseSkillsSection(secLines) {
    const bulleted = secLines.some(l => l.hasBullet);
    const mergedEntries = [];

    for (let i = 0; i < secLines.length; i++) {
      const line = secLines[i];
      const runs = line.hasTextBullet ? stripLeadingBulletRuns(line.columns[0].runs) : line.columns[0].runs.slice();
      // Append any extra column runs on the same line
      for (let c = 1; c < line.columns.length; c++) {
        runs.push({ text: " ", bold: false, italic: false, underline: false, linkUrl: null });
        runs.push(...line.columns[c].runs);
      }

      const plain = runs.map(r => r.text).join("").replace(/\s+/g, " ").trim();
      if (!plain) continue;

      // Does this line start a new skill category?
      const colonIdx = plain.indexOf(":");
      const hasCategoryPrefix =
        colonIdx > 0 &&
        colonIdx <= 48 &&
        !plain.slice(0, colonIdx).includes(",") &&
        !plain.slice(0, colonIdx).includes("(");

      const startsNewCategory =
        mergedEntries.length === 0 ||
        (bulleted ? line.hasBullet : hasCategoryPrefix);

      if (startsNewCategory) {
        mergedEntries.push({ runs: runs.slice(), plain });
      } else {
        // Continuation of previous category line (preserve hyphen wraps!)
        const prev = mergedEntries[mergedEntries.length - 1];
        const prevPlain = prev.plain.trimEnd();
        const isHyphenWrap = /[A-Za-z0-9]-$/.test(prevPlain) && /^[a-z]/.test(plain);
        if (!isHyphenWrap) {
          prev.runs.push({ text: " ", bold: false, italic: false, underline: false, linkUrl: null });
          prev.plain += " " + plain;
        } else {
          prev.plain += plain;
        }
        prev.runs.push(...runs);
      }
    }

    const categories = [];
    mergedEntries.forEach((entry, idx) => {
      // Split runs at the first ':' into label runs and value runs
      const colonPos = entry.plain.indexOf(":");
      let label = "General";
      let valueMd = "";

      if (colonPos > 0 && colonPos <= 48 && !entry.plain.slice(0, colonPos).includes(",")) {
        // Split run list precisely at the first ':'
        let seenColon = false;
        const labelRuns = [];
        const valRuns = [];
        for (let r = 0; r < entry.runs.length; r++) {
          const run = entry.runs[r];
          if (!seenColon) {
            const ci = run.text.indexOf(":");
            if (ci !== -1) {
              seenColon = true;
              const before = run.text.slice(0, ci);
              const after = run.text.slice(ci + 1);
              if (before) labelRuns.push({ ...run, text: before });
              if (after) valRuns.push({ ...run, text: after });
            } else {
              labelRuns.push(run);
            }
          } else {
            valRuns.push(run);
          }
        }
        // Label is already rendered bold in template, so baseline bold = true
        label = runsToMarkdown(labelRuns, { bold: true, italic: false, underline: false, includeLinks: false }).replace(/:$/, "").trim();
        valueMd = runsToMarkdown(valRuns, { bold: false, italic: false, underline: false, includeLinks: true }).trim();
      } else {
        valueMd = runsToMarkdown(entry.runs, { bold: false, italic: false, underline: false, includeLinks: true }).trim();
      }

      const tags = splitSkillsSmart(valueMd);
      if (tags.length > 0 || label !== "General") {
        categories.push({
          id: `cat_${Date.now()}_${idx}`,
          label: label || "General",
          tags
        });
      }
    });

    return {
      categories,
      style: {
        bulleted,
        categoryBold: true
      }
    };
  }

  /**
   * Parses a List section (Summary, Experience, Education, Projects, Achievements, Certifications, etc.)
   * using visual signals (indentation, bold/italic/underline, vector & text bullets, column splits).
   */
  function parseListSection(secId, secName, secLines, bodyFontSize, contentMinX) {
    const isSummaryLike = secId === "summary" || /\b(summary|profile|objective|about)\b/i.test(secName);
    const hasAnyBullet = secLines.some(l => l.hasBullet);
    const hasAnyColumnSplit = secLines.some(l => l.columns.length >= 2);
    const hasAnyDate = secLines.some(l => DATE_RANGE_REGEX.test(l.plain));

    // 1. PARAGRAPH SECTION (e.g. Professional Summary)
    if (isSummaryLike && !hasAnyBullet && !hasAnyDate && !hasAnyColumnSplit) {
      const paragraphs = [];
      let curPara = "";
      let prevY = null;

      for (let i = 0; i < secLines.length; i++) {
        const l = secLines[i];
        const md = runsToMarkdown(l.columns[0].runs, { bold: false, italic: false, underline: false });
        if (!md) continue;

        const isNewPara = prevY !== null && (prevY - l.y) > bodyFontSize * 1.95;
        if (isNewPara && curPara) {
          paragraphs.push(curPara);
          curPara = md;
        } else {
          curPara = joinWrappedMarkdown(curPara, md);
        }
        prevY = l.y;
      }
      if (curPara) paragraphs.push(curPara);

      return {
        items: [{
          title: "",
          subtitle: "",
          duration: "",
          location: "",
          highlights: paragraphs
        }],
        style: {
          displayMode: "paragraph",
          underlineTitles: false,
          headerLayout: "inline",
          subRowLayout: "inline",
          inlineSeparator: " | ",
          subtitleItalic: true
        }
      };
    }

    // Determine section baseline left margin and bullet indentation
    const sectionLeftX = Math.min(...secLines.map(l => l.xMin));
    const bulletLines = secLines.filter(l => l.hasBullet);
    const bulletTextX = bulletLines.length > 0 ? median(bulletLines.map(l => l.textStartX)) : sectionLeftX + 12;

    // Detect if section item headers are underlined (e.g. Resume 1 Projects!)
    const nonBulletLeftHeaders = secLines.filter(l =>
      !l.hasBullet &&
      l.xMin <= sectionLeftX + 8 &&
      l.isBold
    );
    const underlineHeaderCount = nonBulletLeftHeaders.filter(l => l.isUnderline).length;
    const sectionUnderlineTitles = nonBulletLeftHeaders.length > 0 && underlineHeaderCount >= nonBulletLeftHeaders.length * 0.6;

    // Detect whether section uses 2-column split headers or inline pipe headers
    const splitHeaderCount = nonBulletLeftHeaders.filter(l => l.columns.length >= 2).length;
    const pipeHeaderCount = nonBulletLeftHeaders.filter(l => l.columns.length === 1 && l.columns[0].plain.includes("|")).length;
    const defaultHeaderLayout = splitHeaderCount > 0 ? "split" : (pipeHeaderCount > 0 ? "inline" : "split");

    // Detect whether subtitles in this section are italic
    const italicNonBulletLines = secLines.filter(l => !l.hasBullet && l.isItalic && !l.isBold);
    const subtitleItalic = italicNonBulletLines.length > 0 || secId === "experience" || secId === "education";

    const items = [];
    let currentItem = null;
    let lastBulletStartX = bulletTextX;
    let isBulletsOnly = false;

    for (let i = 0; i < secLines.length; i++) {
      const line = secLines[i];
      const col0 = line.columns[0];
      const plain0 = col0.plain;
      if (!plain0) continue;

      // CASE A: Bullet line -> always starts a new highlight on currentItem
      if (line.hasBullet) {
        const cleanRuns = line.hasTextBullet ? stripLeadingBulletRuns(col0.runs) : col0.runs.slice();
        for (let c = 1; c < line.columns.length; c++) {
          cleanRuns.push({ text: " ", bold: false, italic: false, underline: false, linkUrl: null });
          cleanRuns.push(...line.columns[c].runs);
        }
        const md = runsToMarkdown(cleanRuns, { bold: false, italic: false, underline: false });
        if (!md) continue;

        if (!currentItem) {
          // Section starts directly with bullets (e.g. "Achievements & Leadership") -> NO fake "Item Detail" title!
          isBulletsOnly = true;
          currentItem = {
            title: "",
            subtitle: "",
            duration: "",
            location: "",
            highlights: []
          };
          items.push(currentItem);
        }
        currentItem.highlights.push(md);
        lastBulletStartX = line.textStartX;
        continue;
      }

      // CASE B: Non-bullet line — decide if it is:
      //  (1) Wrapped continuation of the active bullet
      //  (2) Sub-row (subtitle + location) directly below an item header
      //  (3) A NEW item header
      const isAtLeftMargin = line.xMin <= sectionLeftX + 6.5;
      const isIndentedLikeBullet = hasAnyBullet && (line.xMin >= lastBulletStartX - 5) && (line.xMin > sectionLeftX + 5.5);
      const hasColSplit = line.columns.length >= 2;
      const hasDate = DATE_RANGE_REGEX.test(line.plain);
      const isPipeHeader = !hasColSplit && plain0.includes("|") && (line.isBold || hasDate);

      // (1) Clearly an indented continuation line of a bullet!
      if (currentItem && currentItem.highlights.length > 0 && isIndentedLikeBullet && !hasColSplit && !isPipeHeader && !(line.isBold && !line.hasMixedBold && isAtLeftMargin)) {
        const allRuns = [];
        line.columns.forEach((c, ci) => {
          if (ci > 0) allRuns.push({ text: " ", bold: false, italic: false, underline: false, linkUrl: null });
          allRuns.push(...c.runs);
        });
        const md = runsToMarkdown(allRuns, { bold: false, italic: false, underline: false });
        if (md) {
          const lastIdx = currentItem.highlights.length - 1;
          currentItem.highlights[lastIdx] = joinWrappedMarkdown(currentItem.highlights[lastIdx], md);
        }
        continue;
      }

      // (2) Sub-row directly under a header (before any highlights):
      //     e.g. Resume 1: "Application Developer"  \t  "Hyderabad, TW" (italic)
      //     e.g. Resume 2 Education: "CGPA: 8.44 / 10.0 | Greater Noida, UP, India" (italic)
      const looksLikeSubRow =
        currentItem &&
        currentItem.highlights.length === 0 &&
        !line.isBold &&
        !hasDate &&
        (
          line.isItalic ||
          (!currentItem.subtitle && !hasDate) ||
          (currentItem.headerLayout === "inline-with-subtitle" && line.isItalic)
        );

      if (looksLikeSubRow) {
        if (hasColSplit) {
          // 2-column split subtitle + location
          const leftMd = runsToMarkdown(line.columns[0].runs, { bold: false, italic: subtitleItalic, underline: false });
          const rightMd = runsToMarkdown(line.columns[line.columns.length - 1].runs, { bold: false, italic: subtitleItalic, underline: false });
          if (currentItem.headerLayout === "inline-with-subtitle" && currentItem.subtitle) {
            currentItem.title = currentItem.title + " | " + currentItem.subtitle;
            currentItem.headerLayout = "inline";
          }
          currentItem.subtitle = leftMd;
          if (rightMd) currentItem.location = rightMd;
          currentItem.subRowLayout = "split";
        } else if (plain0.includes("|")) {
          // Pipe-separated inline sub-row (e.g. "CGPA: 8.44 / 10.0 | Greater Noida, UP, India")
          const fullMd = runsToMarkdown(col0.runs, { bold: false, italic: subtitleItalic, underline: false });
          const parts = fullMd.split(/\s*\|\s*/).map(s => s.trim()).filter(Boolean);
          if (currentItem.headerLayout === "inline-with-subtitle" && currentItem.subtitle) {
            // Promote inline subtitle back into Row 1 title so Row 2 renders cleanly as italic subtitle | location!
            currentItem.title = currentItem.title + " | " + currentItem.subtitle;
            currentItem.headerLayout = "inline";
          }
          if (parts.length >= 2) {
            currentItem.subtitle = parts.slice(0, -1).join(" | ");
            currentItem.location = parts[parts.length - 1];
          } else {
            currentItem.subtitle = fullMd;
          }
          currentItem.subRowLayout = "inline";
        } else {
          const subMd = runsToMarkdown(col0.runs, { bold: false, italic: subtitleItalic, underline: false });
          if (currentItem.headerLayout === "inline-with-subtitle" && currentItem.subtitle) {
            currentItem.title = currentItem.title + " | " + currentItem.subtitle;
            currentItem.headerLayout = "inline";
          }
          currentItem.subtitle = subMd;
          currentItem.subRowLayout = defaultHeaderLayout;
        }
        continue;
      }

      // (3) Is this a NEW item header?
      const isNewHeader =
        !currentItem ||
        hasColSplit ||
        hasDate ||
        isPipeHeader ||
        (isAtLeftMargin && (line.isBold || line.isUnderline));

      if (isNewHeader) {
        const newItem = {
          title: "",
          subtitle: "",
          duration: "",
          location: "",
          highlights: [],
          headerLayout: defaultHeaderLayout,
          subRowLayout: defaultHeaderLayout
        };

        if (hasColSplit) {
          // Split 2-column header (Left: Title, Right: Duration or Location)
          const leftMd = runsToMarkdown(line.columns[0].runs, {
            bold: true,
            italic: false,
            underline: sectionUnderlineTitles
          });
          const rightCol = line.columns[line.columns.length - 1];
          const rightMd = runsToMarkdown(rightCol.runs, { bold: true, italic: false, underline: false });
          newItem.title = leftMd;
          if (DATE_RANGE_REGEX.test(rightCol.plain) || /\b(19|20)\d{2}\b/.test(rightCol.plain)) {
            newItem.duration = rightMd;
          } else {
            newItem.location = rightMd;
          }
          if (line.columns.length >= 3) {
            newItem.subtitle = runsToMarkdown(line.columns[1].runs, { bold: false, italic: subtitleItalic, underline: false });
          }
          newItem.headerLayout = "split";
          newItem.subRowLayout = "split";
        } else if (plain0.includes("|")) {
          // Single-line pipe-separated header (e.g. "Thoughtworks | Application Developer — ... | August 2024 – Present")
          const fullMd = runsToMarkdown(col0.runs, {
            bold: true,
            italic: false,
            underline: sectionUnderlineTitles
          });
          const parts = fullMd.split(/\s*\|\s*/).map(s => s.trim()).filter(Boolean);
          if (parts.length >= 3 && (DATE_RANGE_REGEX.test(parts[parts.length - 1]) || /\b(19|20)\d{2}\b/.test(parts[parts.length - 1]))) {
            newItem.title = parts[0];
            newItem.subtitle = parts.slice(1, -1).join(" | ");
            newItem.duration = parts[parts.length - 1];
            newItem.headerLayout = "inline-with-subtitle";
            newItem.subRowLayout = "inline";
          } else if (parts.length === 2 && (DATE_RANGE_REGEX.test(parts[1]) || /\b(19|20)\d{2}\b/.test(parts[1]))) {
            newItem.title = parts[0];
            newItem.duration = parts[1];
            newItem.headerLayout = "inline";
            newItem.subRowLayout = "inline";
          } else {
            newItem.title = fullMd;
            newItem.headerLayout = "inline";
            newItem.subRowLayout = "inline";
          }
        } else {
          // Single-column header (e.g. Project title "AI-Assisted Software Development" or "Real-Time Sensor Fusion...")
          const fullMd = runsToMarkdown(col0.runs, {
            bold: true,
            italic: false,
            underline: sectionUnderlineTitles
          });
          const dateM = fullMd.match(DATE_RANGE_REGEX);
          if (dateM) {
            newItem.duration = dateM[0].trim();
            newItem.title = fullMd.replace(dateM[0], "").replace(/[-–—,|]+\s*$/, "").trim();
          } else {
            newItem.title = fullMd;
          }
          newItem.headerLayout = defaultHeaderLayout;
          newItem.subRowLayout = defaultHeaderLayout;
        }

        currentItem = newItem;
        items.push(currentItem);
      } else {
        // Fallback: merge onto last highlight or start a highlight
        const md = runsToMarkdown(col0.runs, { bold: false, italic: false, underline: false });
        if (md) {
          if (currentItem.highlights.length > 0) {
            const lastIdx = currentItem.highlights.length - 1;
            currentItem.highlights[lastIdx] = joinWrappedMarkdown(currentItem.highlights[lastIdx], md);
          } else {
            currentItem.highlights.push(md);
          }
        }
      }
    }

    return {
      items,
      style: {
        displayMode: isBulletsOnly ? "bullets-only" : "standard",
        underlineTitles: sectionUnderlineTitles,
        headerLayout: defaultHeaderLayout,
        subRowLayout: defaultHeaderLayout,
        inlineSeparator: " | ",
        subtitleItalic
      }
    };
  }

  /**
   * Main orchestrator: converts Rich PDF Document into { resumeData, designPatch, pdfStyle, summary }.
   */
  function parseRichDocument(doc) {
    const firstPage = doc.pages[0];
    if (!firstPage) {
      throw new Error("PDF contains no readable pages.");
    }

    // Flatten visual lines across all pages
    const allLines = [];
    doc.pages.forEach(pg => {
      pg.lines.forEach(l => allLines.push(l));
    });

    if (allLines.length === 0) {
      throw new Error("No extractable text found in this PDF. Scanned image PDFs are not supported.");
    }

    // 1. Measure dominant body font size, font family, and body text color
    const bodySizeSamples = [];
    const fontFamilyVotes = {};
    const bodyColorVotes = {};

    allLines.forEach(l => {
      const charCount = l.plain.replace(/\s+/g, "").length;
      if (charCount >= 25) {
        bodySizeSamples.push(l.fontSize);
        bodyColorVotes[l.color] = (bodyColorVotes[l.color] || 0) + charCount;
      }
      l.rawRuns.forEach(r => {
        if (!r.isIcon && r.fontInfo && r.fontInfo.editorFont && r.str.trim()) {
          const w = r.str.trim().length;
          fontFamilyVotes[r.fontInfo.editorFont] = (fontFamilyVotes[r.fontInfo.editorFont] || 0) + w;
        }
      });
    });

    const bodyFontSizePt = bodySizeSamples.length > 0 ? median(bodySizeSamples) : median(allLines.map(l => l.fontSize));
    const dominantFont = Object.keys(fontFamilyVotes).sort((a, b) => fontFamilyVotes[b] - fontFamilyVotes[a])[0] || "font-inter";
    const bodyColor = Object.keys(bodyColorVotes).sort((a, b) => bodyColorVotes[b] - bodyColorVotes[a])[0] || "#111111";

    // Candidate name (for filtering header false positives)
    const candidateNameNorm = (allLines[0].columns.map(c => c.plain).join(" ")).toUpperCase().replace(/[^A-Z]/g, "");

    // 2. Detect all Section Headers using visual + semantic signals
    const rawDetectedHeaders = [];
    for (let i = 1; i < allLines.length; i++) {
      const l = allLines[i];
      const pgMinX = (doc.pages[l.page - 1] || firstPage).contentMinX;
      if (isLikelySectionHeader(l, bodyFontSizePt, candidateNameNorm, pgMinX)) {
        const name = l.columns[0].plain.trim();
        const norm = name.toUpperCase().replace(/[^A-Z]/g, "");
        rawDetectedHeaders.push({
          idx: i,
          line: l,
          name,
          isExactKnown: KNOWN_HEADERS_NORM.includes(norm)
        });
      }
    }

    // Filter out consecutive false-positive headers (two headers with 0 content lines between them):
    // If an unknown header immediately follows a known header (e.g. a project title right beneath "PROJECTS"),
    // keep the known header and treat the second line as section content!
    const detectedHeaders = [];
    for (let i = 0; i < rawDetectedHeaders.length; i++) {
      const cur = rawDetectedHeaders[i];
      const prev = detectedHeaders[detectedHeaders.length - 1];
      if (prev && cur.idx === prev.idx + 1 && !cur.isExactKnown) {
        continue;
      }
      detectedHeaders.push(cur);
    }

    // 3. Parse top Header & Personal Details (all lines before first section header)
    const firstHeaderIdx = detectedHeaders.length > 0 ? detectedHeaders[0].idx : Math.min(4, allLines.length);
    const preHeaderLines = allLines.slice(0, firstHeaderIdx);

    // Separate top personal/contact lines from any unheaded summary paragraph above first header
    const personalLines = [];
    const preSummaryLines = [];
    for (let i = 0; i < preHeaderLines.length; i++) {
      const l = preHeaderLines[i];
      const plain = l.plain;
      const isLongProse =
        i >= 2 &&
        plain.length > 65 &&
        !EMAIL_REGEX.test(plain) &&
        !plain.includes("|") &&
        !plain.includes("•") &&
        l.icons.length === 0 &&
        /\b(engineer|developer|software|experienced|passionate|seeking|specializing|building|years)\b/i.test(plain);

      if (isLongProse || preSummaryLines.length > 0) {
        preSummaryLines.push(l);
      } else {
        personalLines.push(l);
      }
    }

    const { personal, headerStyle } = parseHeaderAndContacts(personalLines, doc.allLinkUrls, firstPage.width);

    // 4. Parse each Section
    const sections = [];
    const usedIds = new Set();

    // If an unheaded summary paragraph existed above the first section header, preserve it
    if (preSummaryLines.length > 0) {
      let summaryText = "";
      preSummaryLines.forEach(l => {
        const md = runsToMarkdown(l.columns[0].runs, { bold: false, italic: false, underline: false });
        summaryText = joinWrappedMarkdown(summaryText, md);
      });
      if (summaryText.length > 30) {
        usedIds.add("summary");
        sections.push({
          id: "summary",
          name: "Summary",
          type: "list",
          items: [{ title: "", subtitle: "", duration: "", location: "", highlights: [summaryText] }],
          style: { displayMode: "paragraph", underlineTitles: false, headerLayout: "inline", subRowLayout: "inline", inlineSeparator: " | ", subtitleItalic: true }
        });
      }
    }

    const headerStyleSamples = {
      fontSizes: [],
      colors: [],
      hasRuleBelowCount: 0,
      hasRuleAboveCount: 0,
      ruleColors: [],
      ruleThicknesses: [],
      uppercaseCount: 0,
      centeredCount: 0
    };

    for (let h = 0; h < detectedHeaders.length; h++) {
      const hdr = detectedHeaders[h];
      const startIdx = hdr.idx + 1;
      const endIdx = h < detectedHeaders.length - 1 ? detectedHeaders[h + 1].idx : allLines.length;
      const secLines = allLines.slice(startIdx, endIdx);

      // Collect section header visual metrics
      headerStyleSamples.fontSizes.push(hdr.line.fontSize);
      headerStyleSamples.colors.push(hdr.line.color);
      if (hdr.line.hasRuleBelow) {
        headerStyleSamples.hasRuleBelowCount++;
        headerStyleSamples.ruleColors.push(hdr.line.hasRuleBelow.color);
        headerStyleSamples.ruleThicknesses.push(hdr.line.hasRuleBelow.thickness);
      }
      if (hdr.line.hasRuleAbove) {
        headerStyleSamples.hasRuleAboveCount++;
      }
      if (hdr.name === hdr.name.toUpperCase() && /[A-Z]/.test(hdr.name)) {
        headerStyleSamples.uppercaseCount++;
      }
      const hdrCenter = (hdr.line.xMin + hdr.line.xMax) / 2;
      if (Math.abs(hdrCenter - firstPage.width / 2) <= firstPage.width * 0.12 && hdr.line.xMin > firstPage.contentMinX + 40) {
        headerStyleSamples.centeredCount++;
      }

      const secId = normalizeSectionId(hdr.name, h, usedIds);
      const isSkills = secId === "skills" || /\bskill/i.test(hdr.name);

      if (isSkills) {
        const parsedSkills = parseSkillsSection(secLines);
        sections.push({
          id: secId,
          name: hdr.name, // Preserve exact capitalization from PDF!
          type: "tags",
          categories: parsedSkills.categories,
          style: parsedSkills.style
        });
      } else {
        const parsedList = parseListSection(secId, hdr.name, secLines, bodyFontSizePt, firstPage.contentMinX);
        sections.push({
          id: secId,
          name: hdr.name, // Preserve exact capitalization from PDF!
          type: "list",
          items: parsedList.items,
          style: parsedList.style
        });
      }
    }

    // Propagate resume-wide headerLayout ("inline" vs "split") to sections that had no dates/pipes of their own
    // (e.g., Featured Projects in an inline-header resume) so newly added items/durations stay consistent
    const listSections = sections.filter(s => s.type === "list" && s.style && s.style.displayMode === "standard");
    let inlineVotes = 0, splitVotes = 0;
    listSections.forEach(s => {
      (s.items || []).forEach(it => {
        if (it.headerLayout === "inline" || it.headerLayout === "inline-with-subtitle") inlineVotes++;
        else if (it.headerLayout === "split" && (it.duration || it.location)) splitVotes++;
      });
    });
    if (inlineVotes > 0 && splitVotes === 0) {
      listSections.forEach(s => {
        if (s.style.headerLayout === "split") {
          s.style.headerLayout = "inline";
          s.style.subRowLayout = "inline";
          (s.items || []).forEach(it => {
            if (!it.duration && !it.location) {
              it.headerLayout = "inline";
              it.subRowLayout = "inline";
            }
          });
        }
      });
    }

    // 5. Measure Visual Rhythm (line-height, section spacing, margins, bullet indent, text alignment)
    const wrappedLineGaps = [];
    const rightEdgeOffsets = [];
    const bulletIndentsPt = [];
    const sectionGapsPt = [];
    const itemTitleSizesPt = [];

    for (let i = 1; i < firstPage.lines.length; i++) {
      const prev = firstPage.lines[i - 1];
      const cur = firstPage.lines[i];
      const dy = prev.y - cur.y;
      // Consecutive wrapped body lines (similar font size, non-header)
      if (
        dy >= bodyFontSizePt * 0.95 &&
        dy <= bodyFontSizePt * 1.75 &&
        Math.abs(prev.fontSize - bodyFontSizePt) <= 1.2 &&
        Math.abs(cur.fontSize - bodyFontSizePt) <= 1.2 &&
        !cur.hasBullet &&
        !cur.isBold
      ) {
        wrappedLineGaps.push(dy / bodyFontSizePt);
        // Track right edge of wrapped lines (prev is a non-final line of a paragraph/bullet)
        if (prev.xMax > firstPage.contentMinX + firstPage.contentWidth * 0.72) {
          rightEdgeOffsets.push(firstPage.contentMaxX - prev.xMax);
        }
      }
    }

    firstPage.lines.forEach(l => {
      if (l.hasBullet && l.textStartX > firstPage.contentMinX + 2) {
        bulletIndentsPt.push(l.textStartX - firstPage.contentMinX);
      }
    });

    detectedHeaders.forEach(hdr => {
      if (hdr.line.page === 1 && hdr.idx > 0) {
        const prev = allLines[hdr.idx - 1];
        if (prev && prev.page === 1) {
          const gap = (prev.y - hdr.line.y) - hdr.line.fontSize;
          if (gap > 0 && gap < 35) sectionGapsPt.push(gap);
        }
      }
    });

    // Item title font size samples
    allLines.forEach(l => {
      if (!l.hasBullet && l.isBold && l.xMin <= firstPage.contentMinX + 10) {
        const isHdr = detectedHeaders.some(h => h.line === l);
        if (!isHdr && l !== allLines[0]) {
          itemTitleSizesPt.push(l.fontSize);
        }
      }
    });

    // Scale conversion from PDF points -> A4 CSS pixels (794px wide)
    const scaleToA4Px = 794 / firstPage.width;
    const bodyFontSizePx = Math.max(9.5, Math.min(14.5, +(bodyFontSizePt * scaleToA4Px).toFixed(1)));
    const measuredLineHeight = wrappedLineGaps.length >= 3
      ? Math.max(1.08, Math.min(1.45, +median(wrappedLineGaps).toFixed(2)))
      : 1.22;

    // Margins in mm (1 pt = 25.4 / 72 mm)
    const ptToMm = 25.4 / 72;
    const marginLeftMm = Math.max(4, Math.min(25, firstPage.contentMinX * ptToMm));
    const marginRightMm = Math.max(4, Math.min(25, (firstPage.width - firstPage.contentMaxX) * ptToMm));
    const marginTopMm = Math.max(4, Math.min(25, (firstPage.height - firstPage.contentMaxY) * ptToMm));
    const marginSideMm = (marginLeftMm + marginRightMm) / 2;
    const sliderMarginMm = Math.max(5, Math.min(22, Math.round(marginSideMm)));

    const sectionSpacingPx = sectionGapsPt.length > 0
      ? Math.max(4, Math.min(18, Math.round(median(sectionGapsPt) * scaleToA4Px * 0.75)))
      : 8;

    // Determine justified vs left-aligned body text
    const bodyTextAlign =
      rightEdgeOffsets.length >= 3 && median(rightEdgeOffsets) <= 5.5
        ? "justify"
        : "left";

    // Determine accent color (from section headers -> rules -> header icons -> fallback black)
    const sectionHeaderColor =
      headerStyleSamples.colors.find(c => isChromaticColor(c)) ||
      headerStyleSamples.colors[0] ||
      "#000000";

    const accentColor =
      (isChromaticColor(sectionHeaderColor) && sectionHeaderColor) ||
      (headerStyleSamples.ruleColors.find(c => isChromaticColor(c))) ||
      (isChromaticColor(headerStyle.iconColor) && headerStyle.iconColor) ||
      sectionHeaderColor ||
      "#000000";

    // Section border style
    const hdrCount = Math.max(1, detectedHeaders.length);
    const hasBottomBorder = headerStyleSamples.hasRuleBelowCount >= hdrCount * 0.5;
    const hasTopBorder = headerStyleSamples.hasRuleAboveCount >= hdrCount * 0.5;
    let sectionBorderStyle = "none";
    if (hasBottomBorder && hasTopBorder) sectionBorderStyle = "top-bottom";
    else if (hasBottomBorder) sectionBorderStyle = "bottom";

    const sectionBorderColor = headerStyleSamples.ruleColors[0] || accentColor;
    const sectionBorderWidthPx = headerStyleSamples.ruleThicknesses.length > 0
      ? Math.max(1, Math.min(2.5, +(median(headerStyleSamples.ruleThicknesses) * scaleToA4Px).toFixed(1)))
      : 1;

    const sectionTitleTransform =
      headerStyleSamples.uppercaseCount >= hdrCount * 0.6 ? "uppercase" : "none";
    const sectionTitleAlign =
      headerStyleSamples.centeredCount >= hdrCount * 0.6 ? "center" : "left";

    const sectionTitlePt = headerStyleSamples.fontSizes.length > 0 ? median(headerStyleSamples.fontSizes) : bodyFontSizePt * 1.15;
    const itemTitlePt = itemTitleSizesPt.length > 0 ? median(itemTitleSizesPt) : bodyFontSizePt * 1.02;

    const bulletIndentPx = bulletIndentsPt.length > 0
      ? Math.max(14, Math.min(44, Math.round(median(bulletIndentsPt) * scaleToA4Px)))
      : 16;

    // Build comprehensive PDF Style Profile
    const pdfStyle = {
      sourcePageWidth: firstPage.width,
      sourcePageHeight: firstPage.height,
      marginTopMm: +marginTopMm.toFixed(1),
      marginSideMm: +marginSideMm.toFixed(1),
      bodyFontSizePx,
      bodyColor,
      headingColor: headerStyle.nameColor || "#000000",
      accentColor,
      bodyTextAlign,
      bulletIndentPx,
      // Typography ratios relative to base body font size
      nameSizeEm: +Math.max(1.4, Math.min(2.8, headerStyle.nameFontSizePt / bodyFontSizePt)).toFixed(2),
      contactSizeEm: +Math.max(0.75, Math.min(1.1, headerStyle.contactFontSizePt / bodyFontSizePt)).toFixed(2),
      sectionTitleSizeEm: +Math.max(1.0, Math.min(1.5, sectionTitlePt / bodyFontSizePt)).toFixed(2),
      itemTitleSizeEm: +Math.max(0.95, Math.min(1.25, itemTitlePt / bodyFontSizePt)).toFixed(2),
      subtitleSizeEm: 0.98,
      // Header formatting
      headerAlign: headerStyle.align,
      nameUppercase: headerStyle.nameUppercase,
      locationPosition: headerStyle.locationPosition,
      contactSeparator: headerStyle.contactSeparator,
      contactIcons: headerStyle.contactIcons,
      contactUnderline: headerStyle.contactUnderline,
      contactColor: headerStyle.contactColor,
      contactOrder: headerStyle.contactOrder,
      // Section header formatting
      sectionTitleTransform,
      sectionTitleAlign,
      sectionTitleLetterSpacing: sectionTitleTransform === "uppercase" ? "0.6px" : "0px",
      sectionBorderStyle,
      sectionBorderColor,
      sectionBorderWidthPx
    };

    const resumeData = {
      personal,
      sections
    };

    // Design settings synchronized cleanly with editor controls
    const designPatch = {
      template: "imported",
      font: dominantFont,
      accentColor,
      margin: String(sliderMarginMm),
      fontSize: String(Math.max(9, Math.min(14, Math.round(bodyFontSizePx * 2) / 2))),
      spacing: String(sectionSpacingPx),
      lineHeight: String(Math.round(measuredLineHeight * 20) / 20),
      pdfStyle
    };

    return {
      resumeData,
      designPatch,
      pdfStyle,
      stats: {
        pages: doc.pages.length,
        sections: sections.length,
        font: dominantFont,
        accentColor,
        sectionBorderStyle,
        bodyFontSizePx,
        boldSpans: countFormattedSpans(resumeData, /\*\*.+?\*\*/g),
        italicSpans: countFormattedSpans(resumeData, /(?<!\*)\*(?!\*).+?(?<!\*)\*(?!\*)/g)
      }
    };
  }

  function countFormattedSpans(resumeData, regex) {
    let count = 0;
    (resumeData.sections || []).forEach(sec => {
      (sec.items || []).forEach(it => {
        [it.title, it.subtitle, it.duration, it.location, ...(it.highlights || [])].forEach(str => {
          if (!str) return;
          const m = str.match(regex);
          if (m) count += m.length;
        });
      });
      (sec.categories || []).forEach(cat => {
        [cat.label, ...(cat.tags || [])].forEach(str => {
          if (!str) return;
          const m = str.match(regex);
          if (m) count += m.length;
        });
      });
    });
    return count;
  }

  async function importPDF(fileOrArrayBuffer) {
    const richDoc = await extractRichDocument(fileOrArrayBuffer);
    return parseRichDocument(richDoc);
  }

  global.PDFResumeImporter = {
    importPDF,
    extractRichDocument,
    parseRichDocument,
    splitSkillsSmart,
    joinWrappedMarkdown,
    runsToMarkdown
  };
})(window);
