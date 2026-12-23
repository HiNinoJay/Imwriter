/* Shared Markdown reading and Word export for the browser and desktop app. */
const ImwriterMarkdown = (() => {
  const parser = window.markdownit({ html: true, typographer: false });
  const clean = source => String(source || '').replace(/^\uFEFF/, '').replace(/^---\r?\n[\s\S]*?\r?\n---(?:\r?\n|$)/, '');
  const htmlText = value => new DOMParser().parseFromString(value, 'text/html').body.textContent || '';

  // Markdown treats a leading tab or four spaces as a code block. In prose
  // manuscripts these are usually paragraph indents, which Word supplies itself.
  function prepareMarkdown(source) {
    const lines = clean(source).replace(/\r\n?/g, '\n').split('\n');
    const result = [];
    let fence = '';
    let previousProse = false;
    for (const line of lines) {
      const fenceMatch = line.match(/^[ \t]*(`{3,}|~{3,})/);
      if (fence) {
        result.push(line);
        if (fenceMatch && fenceMatch[1][0] === fence[0] && fenceMatch[1].length >= fence.length) fence = '';
        previousProse = false;
        continue;
      }
      if (fenceMatch) {
        fence = fenceMatch[1];
        result.push(line.trimStart());
        previousProse = false;
        continue;
      }
      if (!line.trim()) { result.push(''); previousProse = false; continue; }
      const leading = line.match(/^[ \t\u3000]+/)?.[0] || '';
      const text = line.slice(leading.length);
      const structure = /^(?:#{1,6}(?:\s|$)|>|[-+*]\s|\d+[.)]\s|(?:[-*_]\s*){3,}$)/.test(text);
      if (structure) {
        result.push(line);
        previousProse = false;
        continue;
      }
      const paragraphIndent = /[\t\u3000]/.test(leading) || leading.length >= 4;
      if (paragraphIndent && previousProse) result.push('');
      result.push(text);
      previousProse = true;
    }
    return result.join('\n');
  }

  function wordCountDetails(source) {
    let text = '';
    const collect = tokens => {
      for (const token of tokens || []) {
        if (['text', 'code_inline', 'code_block', 'fence'].includes(token.type)) text += token.content;
        else if (token.type === 'html_inline' || token.type === 'html_block') text += htmlText(token.content);
        else if (token.type === 'image') text += token.content;
        else if (token.children) collect(token.children);
      }
    };
    collect(parser.parse(prepareMarkdown(source), {}));
    const characters = Array.from(text.replace(/[\s\p{Cf}\p{M}]/gu, ''));
    const punctuation = characters.filter(character => /\p{P}/u.test(character)).length;
    const symbols = characters.filter(character => /\p{S}/u.test(character)).length;
    return { count: characters.length - symbols, punctuation, symbols, total: characters.length };
  }

  function countWords(source) {
    return wordCountDetails(source).count;
  }

  const fontSizes = [
    ['初号', 42], ['小初', 36], ['一号', 26], ['小一', 24], ['二号', 22], ['小二', 18],
    ['三号', 16], ['小三', 15], ['四号', 14], ['小四', 12], ['五号', 10.5], ['小五', 9]
  ];
  const defaultTemplate = () => ({
    id: 'standard', name: '中文投稿标准', titleFont: '宋体', titleSize: 22, titleBold: true,
    titleAlign: 'center', bodyFont: '宋体', bodySize: 12, firstLine: 2, lineSpacing: 1.5, authorName: '', endingInfo: ''
  });
  const font = name => ({ ascii: name, hAnsi: name, eastAsia: name, cs: name });

  function inlineRuns(tokens, style) {
    const { TextRun } = window.docx;
    const runs = [];
    let bold = 0, italic = 0, strike = 0, atStart = true;
    for (const token of tokens || []) {
      if (token.type === 'strong_open') bold++;
      else if (token.type === 'strong_close') bold--;
      else if (token.type === 'em_open') italic++;
      else if (token.type === 'em_close') italic--;
      else if (token.type === 's_open') strike++;
      else if (token.type === 's_close') strike--;
      else if (token.type === 'softbreak' || token.type === 'hardbreak') runs.push(new TextRun({ break: 1 }));
      else if (['text', 'code_inline', 'image', 'html_inline'].includes(token.type)) {
        let text = token.type === 'html_inline' ? htmlText(token.content) : token.content;
        if (atStart && token.type === 'text') text = text.replace(/^[\s\u200B\uFEFF]+/u, '');
        if (text) atStart = false;
        if (text) runs.push(new TextRun({ text, bold: bold > 0, italics: italic > 0, strike: strike > 0,
          font: font(token.type === 'code_inline' ? 'Consolas' : style.font), size: Math.round(style.size * 2), ...((style.bold || bold > 0) ? { bold: true } : {}) }));
      }
    }
    return runs;
  }

  async function wordBlob(source, template = defaultTemplate(), documentTitle = '') {
    const { Document, Packer, Paragraph, TextRun, HeadingLevel } = window.docx;
    const tokens = parser.parse(prepareMarkdown(source), {});
    const paragraphs = [];
    const lists = [];
    const style = { ...defaultTemplate(), ...template };
    const spacing = { after: 120, line: Math.round(240 * style.lineSpacing) };
    const titleStyle = { font: style.titleFont, size: style.titleSize, bold: style.titleBold };
    const bodyStyle = { font: style.bodyFont, size: style.bodySize };
    const firstHeadingIsTitle = tokens[0]?.type === 'heading_open' && tokens[0]?.tag === 'h1';
    let titleUsed = false;
    const addAuthor = () => {
      if (!String(style.authorName || '').trim()) return;
      paragraphs.push(new Paragraph({
        children: [new TextRun({ text: style.authorName, font: font(style.bodyFont), size: Math.round(style.bodySize * 2) })],
        alignment: 'center', spacing
      }));
    };
    if (!firstHeadingIsTitle && documentTitle) {
      paragraphs.push(new Paragraph({
        children: [new TextRun({ text: documentTitle, font: font(style.titleFont), size: Math.round(style.titleSize * 2), bold: style.titleBold })],
        alignment: style.titleAlign, spacing
      }));
      titleUsed = true;
      addAuthor();
    } else if (!firstHeadingIsTitle) addAuthor();
    let heading = 0, quote = 0, prefix = '';
    const headingLevels = [HeadingLevel.HEADING_1, HeadingLevel.HEADING_2, HeadingLevel.HEADING_3,
      HeadingLevel.HEADING_4, HeadingLevel.HEADING_5, HeadingLevel.HEADING_6];
    for (const token of tokens) {
      if (token.type === 'heading_open') heading = Number(token.tag.slice(1)) || 1;
      else if (token.type === 'heading_close') heading = 0;
      else if (token.type === 'blockquote_open') quote++;
      else if (token.type === 'blockquote_close') quote = Math.max(0, quote - 1);
      else if (token.type === 'bullet_list_open') lists.push({ ordered: false });
      else if (token.type === 'ordered_list_open') lists.push({ ordered: true, next: Number(token.attrGet('start')) || 1 });
      else if (token.type === 'bullet_list_close' || token.type === 'ordered_list_close') lists.pop();
      else if (token.type === 'list_item_open' && lists.length) {
        const list = lists[lists.length - 1];
        prefix = list.ordered ? `${list.next++}. ` : '• ';
      } else if (token.type === 'inline') {
        const isTitle = firstHeadingIsTitle && !titleUsed && heading === 1;
        const children = inlineRuns(token.children, isTitle ? titleStyle : { ...bodyStyle, bold: Boolean(heading) });
        if (prefix) children.unshift(new TextRun({ text: prefix, font: font(style.bodyFont), size: Math.round(style.bodySize * 2) }));
        paragraphs.push(new Paragraph({
          children,
          ...(!isTitle && heading ? { heading: headingLevels[heading - 1] } : {}),
          ...(isTitle ? { alignment: style.titleAlign } : quote || lists.length ? { indent: { left: 360 * (quote + lists.length) } }
            : !heading ? { indent: { firstLine: Math.round(style.firstLine * style.bodySize * 20) } } : {}),
          spacing
        }));
        if (isTitle) { titleUsed = true; addAuthor(); }
        prefix = '';
      } else if (token.type === 'fence' || token.type === 'code_block' || token.type === 'html_block') {
        const value = token.type === 'html_block' ? htmlText(token.content) : token.content;
        for (const line of value.replace(/\n$/, '').split('\n')) {
          paragraphs.push(new Paragraph({ children: [new TextRun({ text: line, font: font(token.type === 'html_block' ? style.bodyFont : 'Consolas'), size: Math.round(style.bodySize * 2) })] }));
        }
      }
    }
    if (String(style.endingInfo || '').trim()) {
      const lines = String(style.endingInfo).trim().split(/\r?\n/);
      lines.forEach((line, index) => paragraphs.push(new Paragraph({
        children: [new TextRun({ text: line, font: font(style.bodyFont), size: Math.round(style.bodySize * 2) })],
        alignment: 'left', spacing: { ...spacing, ...(index === 0 ? { before: 240 } : {}) }
      })));
    }
    const document = new Document({ sections: [{ children: paragraphs.length ? paragraphs : [new Paragraph('')] }] });
    return Packer.toBlob(document);
  }

  function pdfDefinition(source, template = defaultTemplate(), documentTitle = '') {
    const style = { ...defaultTemplate(), ...template };
    const tokens = parser.parse(prepareMarkdown(source), {});
    const content = [];
    const firstHeadingIsTitle = tokens[0]?.type === 'heading_open' && tokens[0]?.tag === 'h1';
    const lineHeight = style.lineSpacing;
    const addAuthor = () => {
      if (String(style.authorName || '').trim()) content.push({
        text: style.authorName, fontSize: style.bodySize, alignment: 'center', lineHeight, margin: [0, 0, 0, 6]
      });
    };
    if (!firstHeadingIsTitle) {
      if (documentTitle) content.push({
        text: documentTitle, fontSize: style.titleSize, bold: style.titleBold,
        alignment: style.titleAlign, lineHeight, margin: [0, 0, 0, 6]
      });
      addAuthor();
    }
    function inline(tokens) {
      const parts = [];
      let bold = 0, italic = 0, strike = 0;
      for (const token of tokens || []) {
        if (token.type === 'strong_open') bold++;
        else if (token.type === 'strong_close') bold--;
        else if (token.type === 'em_open') italic++;
        else if (token.type === 'em_close') italic--;
        else if (token.type === 's_open') strike++;
        else if (token.type === 's_close') strike--;
        else if (token.type === 'softbreak' || token.type === 'hardbreak') parts.push({ text: '\n' });
        else if (['text', 'code_inline', 'image', 'html_inline'].includes(token.type)) {
          const text = token.type === 'html_inline' ? htmlText(token.content) : token.content;
          if (text) parts.push({ text, ...(bold ? { bold: true } : {}), ...(italic ? { italics: true } : {}), ...(strike ? { decoration: 'lineThrough' } : {}) });
        }
      }
      if (parts.length) parts[0].text = parts[0].text.replace(/^[\s\u200B\uFEFF]+/u, '');
      return parts;
    }
    let heading = 0, quote = 0, prefix = '', titleUsed = false;
    const lists = [];
    for (const token of tokens) {
      if (token.type === 'heading_open') heading = Number(token.tag.slice(1)) || 1;
      else if (token.type === 'heading_close') heading = 0;
      else if (token.type === 'blockquote_open') quote++;
      else if (token.type === 'blockquote_close') quote = Math.max(0, quote - 1);
      else if (token.type === 'bullet_list_open') lists.push({ ordered: false });
      else if (token.type === 'ordered_list_open') lists.push({ ordered: true, next: Number(token.attrGet('start')) || 1 });
      else if (token.type === 'bullet_list_close' || token.type === 'ordered_list_close') lists.pop();
      else if (token.type === 'list_item_open' && lists.length) {
        const list = lists[lists.length - 1];
        prefix = list.ordered ? `${list.next++}. ` : '• ';
      } else if (token.type === 'inline') {
        const isTitle = firstHeadingIsTitle && !titleUsed && heading === 1;
        const parts = inline(token.children);
        if (prefix) parts.unshift({ text: prefix });
        content.push({
          text: parts, fontSize: isTitle ? style.titleSize : style.bodySize,
          bold: isTitle ? style.titleBold : Boolean(heading), alignment: isTitle ? style.titleAlign : 'left',
          ...(!heading && !quote && !lists.length && style.firstLine > 0
            ? { leadingIndent: Number(style.firstLine) * Number(style.bodySize) } : {}),
          lineHeight, margin: [isTitle ? 0 : (quote + lists.length) * 18, 0, 0, 6]
        });
        if (isTitle) { titleUsed = true; addAuthor(); }
        prefix = '';
      } else if (['fence', 'code_block', 'html_block'].includes(token.type)) {
        const value = token.type === 'html_block' ? htmlText(token.content) : token.content;
        content.push({ text: value.trimEnd(), fontSize: style.bodySize, lineHeight, margin: [0, 0, 0, 6] });
      }
    }
    if (String(style.endingInfo || '').trim()) content.push({
      text: String(style.endingInfo).trim(), fontSize: style.bodySize, lineHeight, margin: [0, 12, 0, 0]
    });
    return { pageSize: 'A4', pageMargins: [72, 72, 72, 72], defaultStyle: { font: 'NotoSerifSC', fontSize: style.bodySize }, content };
  }

  return { countWords, wordCountDetails, wordBlob, pdfDefinition, defaultTemplate, fontSizes };
})();
