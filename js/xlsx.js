// 간단한 엑셀(.xlsx) 만들기 — 시트 여러 개, 머리글 굵게/색, 테두리, 열 너비, 머리글 고정
const Xlsx = (() => {
  const x = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]))
                          .replace(/[\x00-\x08\x0B\x0C\x0E-\x1F]/g, '');
  const col = n => { let s = ''; n++; while (n) { const m = (n - 1) % 26; s = String.fromCharCode(65 + m) + s; n = Math.floor((n - 1) / 26); } return s; };
  const NS = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main';
  const HEAD = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n';
  function sheetXml(sh) {
    const rows = [sh.headers, ...sh.rows];
    let o = `${HEAD}<worksheet xmlns="${NS}"><sheetViews><sheetView workbookViewId="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews><cols>`;
    o += sh.widths.map((w, i) => `<col min="${i + 1}" max="${i + 1}" width="${w}" customWidth="1"/>`).join('') + '</cols><sheetData>';
    rows.forEach((r, ri) => {
      o += `<row r="${ri + 1}">`;
      r.forEach((v, ci) => {
        const ref = col(ci) + (ri + 1), s = ri === 0 ? 1 : 2;
        if (v === null || v === undefined || v === '') o += `<c r="${ref}" s="${s}"/>`;
        else if (typeof v === 'number' && isFinite(v)) o += `<c r="${ref}" s="${s}"><v>${v}</v></c>`;
        else o += `<c r="${ref}" s="${s}" t="inlineStr"><is><t xml:space="preserve">${x(v)}</t></is></c>`;
      });
      o += '</row>';
    });
    return o + '</sheetData></worksheet>';
  }
  const STYLES = `${HEAD}<styleSheet xmlns="${NS}"><fonts count="2"><font><sz val="11"/><name val="맑은 고딕"/><family val="2"/></font><font><b/><sz val="11"/><name val="맑은 고딕"/><family val="2"/></font></fonts><fills count="3"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill><fill><patternFill patternType="solid"><fgColor rgb="FFFDE9DC"/><bgColor indexed="64"/></patternFill></fill></fills><borders count="2"><border><left/><right/><top/><bottom/><diagonal/></border><border><left style="thin"><color rgb="FF999999"/></left><right style="thin"><color rgb="FF999999"/></right><top style="thin"><color rgb="FF999999"/></top><bottom style="thin"><color rgb="FF999999"/></bottom><diagonal/></border></borders><cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs><cellXfs count="3"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/><xf numFmtId="0" fontId="1" fillId="2" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="center" vertical="center"/></xf><xf numFmtId="0" fontId="0" fillId="0" borderId="1" xfId="0" applyBorder="1" applyAlignment="1"><alignment vertical="center" wrapText="1"/></xf></cellXfs><cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>`;
  // sheets: [{name, headers:[], rows:[[]], widths:[]}]
  function build(sheets) {
    const safeName = s => s.replace(/[\[\]:*?\/\\]/g, '_').slice(0, 31);
    const files = [
      { name: '[Content_Types].xml', data: `${HEAD}<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>${sheets.map((_, i) => `<Override PartName="/xl/worksheets/sheet${i + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`).join('')}</Types>` },
      { name: '_rels/.rels', data: `${HEAD}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>` },
      { name: 'xl/workbook.xml', data: `${HEAD}<workbook xmlns="${NS}" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets>${sheets.map((s, i) => `<sheet name="${x(safeName(s.name))}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`).join('')}</sheets></workbook>` },
      { name: 'xl/_rels/workbook.xml.rels', data: `${HEAD}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${sheets.map((_, i) => `<Relationship Id="rId${i + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet${i + 1}.xml"/>`).join('')}<Relationship Id="rId${sheets.length + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>` },
      { name: 'xl/styles.xml', data: STYLES },
      ...sheets.map((s, i) => ({ name: `xl/worksheets/sheet${i + 1}.xml`, data: sheetXml(s) })),
    ];
    return Zip.build(files, 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
  }

  // ---- 서식 있는 책: 병합, 테두리, 사진, 인쇄 설정 (일일 작업 일보용)
  const FONTS = ['<sz val="10"/>', '<b/><sz val="10"/>', '<b/><sz val="16"/>', '<b/><sz val="14"/>', '<sz val="9"/><color rgb="FF555555"/>', '<b/><sz val="10"/><color rgb="FFC00000"/>', '<sz val="14"/>'];
  const FILLS = ['<patternFill patternType="none"/>', '<patternFill patternType="gray125"/>', '<patternFill patternType="solid"><fgColor rgb="FFFDE9DC"/><bgColor indexed="64"/></patternFill>', '<patternFill patternType="solid"><fgColor rgb="FFFFFF99"/><bgColor indexed="64"/></patternFill>'];
  //            이름: [글꼴, 채움, 테두리, 가로, 세로]
  const XF = { none: [0, 0, 0, 'left', 'center'], title: [2, 0, 0, 'left', 'center'], title2: [3, 0, 1, 'center', 'center'], th: [1, 2, 1, 'center', 'center'], td: [0, 0, 1, 'center', 'center'], tdl: [0, 0, 1, 'left', 'center'],
    text: [0, 0, 1, 'left', 'top'], num: [0, 0, 1, 'center', 'center'], sum: [1, 2, 1, 'center', 'center'], hl: [1, 3, 1, 'center', 'center'], bad: [5, 0, 1, 'center', 'center'], note: [4, 0, 0, 'left', 'center'], to: [6, 0, 0, 'left', 'center'] };
  const XN = Object.keys(XF), side = t => `<${t} style="thin"><color auto="1"/></${t}>`;
  const BSTYLES = `${HEAD}<styleSheet xmlns="${NS}"><fonts count="${FONTS.length}">${FONTS.map(f => `<font>${f}<name val="맑은 고딕"/><family val="2"/></font>`).join('')}</fonts><fills count="${FILLS.length}">${FILLS.map(f => `<fill>${f}</fill>`).join('')}</fills>` +
    `<borders count="2"><border><left/><right/><top/><bottom/><diagonal/></border><border>${['left', 'right', 'top', 'bottom'].map(side).join('')}<diagonal/></border></borders><cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>` +
    `<cellXfs count="${XN.length}">${XN.map(k => { const [f, l, b, h, v] = XF[k]; return `<xf numFmtId="0" fontId="${f}" fillId="${l}" borderId="${b}" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="${h}" vertical="${v}" wrapText="1"/></xf>`; }).join('')}</cellXfs>` +
    `<cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>`;
  function sheet(name, cols) {
    const s = { name, cols, rows: [], merges: [], images: [], breaks: [] };
    // cells: [첫 열, 끝 열, 값, 서식, 아래로 더 합칠 줄 수]. 값이 null이면 위 칸에 합쳐진 자리
    s.row = (h, cells) => { const r = s.rows.push({ h, cells }) - 1; for (const [a, b, v, , down = 0] of cells) if (v !== null && (b > a || down)) s.merges.push(`${col(a)}${r + 1}:${col(b)}${r + 1 + down}`); return r; };
    s.pageBreak = () => s.breaks.push(s.rows.length);
    s.image = (im, r, c, bw, bh) => { const k = Math.min(bw / im.w, bh / im.h), w = Math.round(im.w * k), h = Math.round(im.h * k); s.images.push({ ...im, r, c, w, h, dx: Math.round((bw - w) / 2) + 6, dy: Math.round((bh - h) / 2) + 5 }); };
    return s;
  }
  function bookSheetXml(s, active) {
    let o = `${HEAD}<worksheet xmlns="${NS}" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheetPr><pageSetUpPr fitToPage="1"/></sheetPr><sheetViews><sheetView ${active ? 'tabSelected="1" ' : ''}showGridLines="0" workbookViewId="0"/></sheetViews><sheetFormatPr defaultRowHeight="18"/><cols>` +
      s.cols.map((w, i) => `<col min="${i + 1}" max="${i + 1}" width="${w}" customWidth="1"/>`).join('') + '</cols><sheetData>';
    s.rows.forEach((r, i) => {
      o += `<row r="${i + 1}" ht="${Math.round(r.h * 10) / 10}" customHeight="1">`;
      for (const [a, b, v, st] of r.cells) for (let c = a; c <= b; c++) {
        const ref = col(c) + (i + 1), k = XN.indexOf(st);
        if (c > a || v === null || v === undefined || v === '') o += `<c r="${ref}" s="${k}"/>`;
        else if (typeof v === 'number' && isFinite(v)) o += `<c r="${ref}" s="${k}"><v>${v}</v></c>`;
        else o += `<c r="${ref}" s="${k}" t="inlineStr"><is><t xml:space="preserve">${x(v)}</t></is></c>`;
      }
      o += '</row>';
    });
    return o + '</sheetData>' + (s.merges.length ? `<mergeCells count="${s.merges.length}">${s.merges.map(m => `<mergeCell ref="${m}"/>`).join('')}</mergeCells>` : '') +
      '<printOptions horizontalCentered="1"/><pageMargins left="0.5" right="0.5" top="0.6" bottom="0.6" header="0.3" footer="0.3"/><pageSetup paperSize="9" orientation="portrait" fitToWidth="1" fitToHeight="0"/>' +
      (s.breaks.length ? `<rowBreaks count="${s.breaks.length}" manualBreakCount="${s.breaks.length}">${s.breaks.map(b => `<brk id="${b}" max="16383" man="1"/>`).join('')}</rowBreaks>` : '') + (s.images.length ? '<drawing r:id="rId1"/>' : '') + '</worksheet>';
  }
  function book(sheets) {   // 마지막 시트가 열린 상태로 저장
    const REL = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships', PKG = 'http://schemas.openxmlformats.org/package/2006', last = sheets.length - 1, files = [], media = []; let ct = '';
    sheets.forEach((s, i) => {
      const k = i + 1; files.push({ name: `xl/worksheets/sheet${k}.xml`, data: bookSheetXml(s, i === last) });
      ct += `<Override PartName="/xl/worksheets/sheet${k}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`;
      if (!s.images.length) return;
      ct += `<Override PartName="/xl/drawings/drawing${k}.xml" ContentType="application/vnd.openxmlformats-officedocument.drawing+xml"/>`;
      files.push({ name: `xl/worksheets/_rels/sheet${k}.xml.rels`, data: `${HEAD}<Relationships xmlns="${PKG}/relationships"><Relationship Id="rId1" Type="${REL}/drawing" Target="../drawings/drawing${k}.xml"/></Relationships>` });
      let d = '', rel = '';
      s.images.forEach((im, j) => {
        const file = `image${media.length + 1}.${im.ext}`; media.push({ name: 'xl/media/' + file, data: im.u8 });
        rel += `<Relationship Id="rId${j + 1}" Type="${REL}/image" Target="../media/${file}"/>`;
        d += `<xdr:oneCellAnchor><xdr:from><xdr:col>${im.c}</xdr:col><xdr:colOff>${im.dx * 9525}</xdr:colOff><xdr:row>${im.r}</xdr:row><xdr:rowOff>${im.dy * 9525}</xdr:rowOff></xdr:from><xdr:ext cx="${im.w * 9525}" cy="${im.h * 9525}"/>` +
          `<xdr:pic><xdr:nvPicPr><xdr:cNvPr id="${j + 2}" name="사진 ${j + 1}"/><xdr:cNvPicPr><a:picLocks noChangeAspect="1"/></xdr:cNvPicPr></xdr:nvPicPr><xdr:blipFill><a:blip r:embed="rId${j + 1}"/><a:stretch><a:fillRect/></a:stretch></xdr:blipFill>` +
          `<xdr:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="${im.w * 9525}" cy="${im.h * 9525}"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></xdr:spPr></xdr:pic><xdr:clientData/></xdr:oneCellAnchor>`;
      });
      files.push({ name: `xl/drawings/drawing${k}.xml`, data: `${HEAD}<xdr:wsDr xmlns:xdr="http://schemas.openxmlformats.org/drawingml/2006/spreadsheetDrawing" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:r="${REL}">${d}</xdr:wsDr>` });
      files.push({ name: `xl/drawings/_rels/drawing${k}.xml.rels`, data: `${HEAD}<Relationships xmlns="${PKG}/relationships">${rel}</Relationships>` });
    });
    const main = [
      { name: '[Content_Types].xml', data: `${HEAD}<Types xmlns="${PKG}/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Default Extension="jpeg" ContentType="image/jpeg"/><Default Extension="png" ContentType="image/png"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>${ct}</Types>` },
      { name: '_rels/.rels', data: `${HEAD}<Relationships xmlns="${PKG}/relationships"><Relationship Id="rId1" Type="${REL}/officeDocument" Target="xl/workbook.xml"/></Relationships>` },
      { name: 'xl/workbook.xml', data: `${HEAD}<workbook xmlns="${NS}" xmlns:r="${REL}"><bookViews><workbookView activeTab="${last}" firstSheet="${Math.max(0, last - 6)}"/></bookViews><sheets>${sheets.map((s, i) => `<sheet name="${x(s.name)}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`).join('')}</sheets></workbook>` },
      { name: 'xl/_rels/workbook.xml.rels', data: `${HEAD}<Relationships xmlns="${PKG}/relationships">${sheets.map((_, i) => `<Relationship Id="rId${i + 1}" Type="${REL}/worksheet" Target="worksheets/sheet${i + 1}.xml"/>`).join('')}<Relationship Id="rId${sheets.length + 1}" Type="${REL}/styles" Target="styles.xml"/></Relationships>` },
      { name: 'xl/styles.xml', data: BSTYLES },
    ];
    return Zip.build([...main, ...files, ...media], 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
  }
  return { build, sheet, book };
})();
