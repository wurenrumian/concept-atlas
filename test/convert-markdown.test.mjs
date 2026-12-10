import test from 'node:test';
import assert from 'node:assert/strict';
import { convertMarkdownToScroll, slugifyHeading } from '../src/model/convert-markdown.js';
import { validateMdxSource } from '../src/model/validate-content.js';

const errorsOf = source =>
  validateMdxSource(source, { mode: 'scroll' }).diagnostics.filter(
    item => item.severity === 'error'
  );

test('frontmatter and the first H1 name the document; H2s become sections', () => {
  const output = convertMarkdownToScroll(
    [
      '---',
      'title: 示例文档',
      'summary: 一句话摘要',
      '---',
      '',
      '# 示例文档',
      '',
      '引言段。',
      '',
      '## 第一章',
      '',
      '正文一。',
      '',
      '## 第一章',
      '',
      '正文二。',
      ''
    ].join('\n'),
    { fallbackTitle: 'ignored' }
  );
  assert.match(output, /<ScrollHeader title="示例文档">一句话摘要<\/ScrollHeader>/);
  assert.match(output, /<ScrollSection title="第一章" id="第一章">/);
  assert.match(output, /<ScrollSection title="第一章" id="第一章-1">/);
  assert.equal((output.match(/# 示例文档/g) || []).length, 0, 'the consumed H1 must not reappear');
  assert.deepEqual(errorsOf(output), []);
});

test('fallback title comes from the caller when neither frontmatter nor H1 exists', () => {
  const output = convertMarkdownToScroll('只有正文。\n', { fallbackTitle: 'file-stem' });
  assert.match(output, /<ScrollHeader title="file-stem" \/>/);
  assert.deepEqual(errorsOf(output), []);
});

test('fences shield headings and braces; outside code, braces are escaped', () => {
  const output = convertMarkdownToScroll(
    [
      '# 标题',
      '',
      '## 代码',
      '',
      '行内 `{x}` 不动，正文 {y} 要转义。',
      '',
      '```js',
      '## 不是标题',
      'const o = { a: 1 };',
      '```',
      ''
    ].join('\n')
  );
  assert.match(output, /\{x\}/);
  assert.match(output, /\\\{y\\\}/);
  assert.equal((output.match(/<ScrollSection/g) || []).length, 1);
  assert.match(output, /## 不是标题/);
  assert.deepEqual(errorsOf(output), []);
});

test('HTML tags and comments are stripped outside code; autolinks survive as links', () => {
  const output = convertMarkdownToScroll(
    [
      '## 标签',
      '',
      '<div class="note">看这里</div>，官网 <https://example.com>，邮箱 <a@b.com>。<!-- 注释 -->',
      '',
      '`<span>code 里不动</span>`',
      ''
    ].join('\n')
  );
  assert.match(output, /看这里/);
  assert.doesNotMatch(output, /class="note"/);
  assert.doesNotMatch(output, /注释/);
  assert.match(output, /\[https:\/\/example\.com\]\(https:\/\/example\.com\)/);
  assert.match(output, /\[a@b\.com\]\(mailto:a@b\.com\)/);
  assert.match(output, /<span>code 里不动<\/span>/);
  assert.deepEqual(errorsOf(output), []);
});

test('plain tables upgrade to DataTable and widen their section; formatted tables stay Markdown', () => {
  const output = convertMarkdownToScroll(
    [
      '## 数据',
      '',
      '| 名 | 值 |',
      '| --- | ---: |',
      '| 甲 | 1 |',
      '| 乙 | 2 |',
      '',
      '## 链接表',
      '',
      '| 名 | 站点 |',
      '| --- | --- |',
      '| 甲 | [官网](https://example.com) |',
      ''
    ].join('\n')
  );
  assert.match(output, /<ScrollSection title="数据" id="数据" wide>/);
  assert.match(
    output,
    /<DataTable headers=\{\["名","值"\]} rows=\{\[\["甲","1"\],\["乙","2"\]\]} \/>/
  );
  assert.doesNotMatch(output, /<ScrollSection title="链接表"[^>]*wide/);
  assert.match(output, /\| \[官网\]\(https:\/\/example\.com\) \|/);
  assert.deepEqual(errorsOf(output), []);
});

test('ordered lists become Flow steps; task lists become Checklist', () => {
  const output = convertMarkdownToScroll(
    [
      '## 步骤',
      '',
      '1. **准备**：装好依赖',
      '2. **运行**：执行构建',
      '',
      '## 清单',
      '',
      '- [x] 已完成项',
      '- [ ] 待办项',
      ''
    ].join('\n')
  );
  assert.match(output, /<Flow steps=\{\[\{"title":"准备","description":"装好依赖"\}/);
  assert.match(output, /"status":"pass"/);
  assert.match(output, /"status":"todo"/);
  assert.deepEqual(errorsOf(output), []);
});

test('task lists tolerate inline code but link-bearing tasks stay faithful prose', () => {
  const withCode = convertMarkdownToScroll(
    ['## 清单', '', '- [x] 同目录 `.md` 链接改写', '- [ ] 核对判据', ''].join('\n')
  );
  assert.match(withCode, /<Checklist items=\{\[\{"text":"同目录 \.md 链接改写","status":"pass"\}/);
  assert.deepEqual(errorsOf(withCode), []);

  const withLink = convertMarkdownToScroll(
    ['## 清单', '', '- [ ] 看 [文档](https://example.com)', '- [x] 完成', ''].join('\n')
  );
  assert.doesNotMatch(withLink, /<Checklist|<Definition>/);
  assert.match(withLink, /- \[ \] 看 \[文档\]\(https:\/\/example\.com\)/);
  assert.deepEqual(errorsOf(withLink), []);
});

test('short parallel items become side-by-side Definition cards; quotes become Quote', () => {
  const output = convertMarkdownToScroll(
    [
      '## 要点',
      '',
      '- **第一**：要点一',
      '- **第二**：要点二',
      '',
      '> 一句引言',
      '> 跨两行',
      ''
    ].join('\n')
  );
  assert.match(output, /<ScrollGrid columns="2">\n<Definition>\*\*第一\*\*：要点一<\/Definition>/);
  assert.match(output, /<Quote>\n一句引言\n跨两行\n<\/Quote>/);
  assert.deepEqual(errorsOf(output), []);
});

test('fences become CodeBlock and Mermaid with template-literal escaping', () => {
  const output = convertMarkdownToScroll(
    [
      '## 代码',
      '',
      '```js',
      'const s = `模板 ${x}`;',
      '```',
      '',
      '```mermaid',
      'flowchart LR; A --> B',
      '```',
      ''
    ].join('\n')
  );
  assert.match(output, /<CodeBlock language="js" code=\{`const s = \\`模板 \\\$\{x\}\\`;`\} \/>/);
  assert.match(output, /<Mermaid chart=\{`flowchart LR; A --> B`\} \/>/);
  assert.deepEqual(errorsOf(output), []);
});

test('standalone images become Figure and sibling .md links are rewritten to .html', () => {
  const output = convertMarkdownToScroll(
    [
      '## 图与链',
      '',
      '![架构图](./assets/a.png)',
      '',
      '见 [另一篇](./other.md#小节) 与参考 [ref][r]。',
      '',
      '[r]: ./ref.md',
      ''
    ].join('\n')
  );
  assert.match(output, /<Figure src="\.\/assets\/a\.png" alt="架构图" \/>/);
  assert.match(output, /\.\/other\.html#小节/);
  assert.match(output, /\.\/ref\.html/);
  assert.deepEqual(errorsOf(output), []);
});

test('short sibling H3 sections are grouped side by side', () => {
  const output = convertMarkdownToScroll(
    ['## 章', '', '### 甲', '', '甲的短内容。', '', '### 乙', '', '乙的短内容。', ''].join('\n')
  );
  assert.match(output, /<ScrollGrid columns="2">\n<Stack>\n### 甲/);
  assert.match(output, /### 乙/);
  assert.deepEqual(errorsOf(output), []);
});

test('plain mode keeps every block as faithful prose', () => {
  const output = convertMarkdownToScroll(
    [
      '## 数据',
      '',
      '| 名 | 值 |',
      '| --- | --- |',
      '| 甲 | 1 |',
      '',
      '```js',
      'const a = 1;',
      '```',
      ''
    ].join('\n'),
    { plain: true }
  );
  assert.doesNotMatch(output, /<DataTable|<CodeBlock/);
  assert.match(output, /\| 名 \| 值 \|/);
  assert.match(output, /```js/);
  assert.deepEqual(errorsOf(output), []);
});

test('a kitchen-sink document converts and validates without errors', () => {
  const output = convertMarkdownToScroll(
    [
      '# 综合',
      '',
      '开篇 [[wiki]] 风格与 {JSON} 以及 a < b 的比较。',
      '',
      '## 第一节',
      '',
      '1. 第一步先看清输入',
      '2. 第二步动手处理',
      '',
      '## 第二节',
      '',
      '| 项 | 说明 |',
      '| --- | --- |',
      '| 甲 | 纯文本 |',
      '',
      '> 结论先行',
      ''
    ].join('\n')
  );
  const result = validateMdxSource(output, { mode: 'scroll' });
  assert.equal(result.carrier, 'scroll');
  assert.deepEqual(errorsOf(output), []);
  assert.match(output, /\\\{JSON\\\}/);
  assert.match(output, /a < b/);
});

test('slugifyHeading mirrors the shell slug rules', () => {
  assert.equal(slugifyHeading('Hello World!'), 'hello-world');
  assert.equal(slugifyHeading('中文 标题'), '中文-标题');
  assert.equal(slugifyHeading('!!!'), 'section');
});
