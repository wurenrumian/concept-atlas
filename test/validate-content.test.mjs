import test from 'node:test';
import assert from 'node:assert/strict';
import {
  validateMdxSource,
  analyzeMdxSource,
  countBySeverity,
  detectFeatures,
  extractPageTitle,
  KNOWN_COMPONENT_SET
} from '../src/model/validate-content.js';

const errorsOf = result =>
  result.diagnostics.filter(item => item.severity === 'error').map(item => item.code);
const warningsOf = result =>
  result.diagnostics.filter(item => item.severity === 'warning').map(item => item.code);

const doc = body =>
  `<ScrollDocument>\n  <ScrollHeader title="T">intro</ScrollHeader>\n  <ScrollSection title="S">\n${body}\n  </ScrollSection>\n</ScrollDocument>`;

const rootContent = `<Definition>定义。</Definition>`;

test('a valid scroll document has no diagnostics', () => {
  const source = `<ScrollDocument>\n  <ScrollHeader title="T">intro</ScrollHeader>\n  <ScrollSection title="A"><ScrollProse>p</ScrollProse></ScrollSection>\n  <ScrollSection title="B"><ScrollProse>p</ScrollProse></ScrollSection>\n</ScrollDocument>`;
  const result = validateMdxSource(source);
  assert.equal(result.carrier, 'scroll');
  assert.deepEqual(result.diagnostics, []);
});

test('the removed atlas shell is an error, not a warning', () => {
  const result = validateMdxSource(
    `<ExplainPage id="p" title="T" summary="S"><ConceptGraph root="r"><ConceptNode id="r" title="r" summary="s"><Definition>d</Definition></ConceptNode></ConceptGraph></ExplainPage>`
  );
  assert.equal(result.carrier, null);
  assert.ok(errorsOf(result).includes('ATLAS_REMOVED'));
  assert.ok(!KNOWN_COMPONENT_SET.has('ExplainPage'));
  assert.ok(!KNOWN_COMPONENT_SET.has('ConceptNode'));
});

test('unknown component names are errors, known names are not', () => {
  const bad = validateMdxSource(doc(`${rootContent}\n    <ConceptNoed id="x" />`));
  assert.ok(errorsOf(bad).includes('UNKNOWN_COMPONENT'));

  const good = validateMdxSource(doc(`${rootContent}\n    <Insight>ok</Insight>`));
  assert.deepEqual(errorsOf(good), []);
  assert.ok(KNOWN_COMPONENT_SET.has('Insight'));
});

test('carrier errors: missing and atlas removed', () => {
  assert.ok(
    errorsOf(validateMdxSource('<ConceptNode id="a" title="a" level="L0" summary="s" />')).includes(
      'CARRIER_MISSING'
    )
  );

  const atlasOnly = validateMdxSource(
    `<ExplainPage id="p" title="T" summary="S"><ScrollDocument><ScrollHeader title="T">x</ScrollHeader></ScrollDocument></ExplainPage>`
  );
  assert.ok(errorsOf(atlasOnly).includes('ATLAS_REMOVED'));
});

test('array props accept arrays and reject strings or non-array expressions', () => {
  const stringSteps = validateMdxSource(doc(`${rootContent}\n    <Flow steps="nope" />`));
  assert.ok(warningsOf(stringSteps).includes('PROP_EXPECTS_ARRAY'));

  const objectSteps = validateMdxSource(doc(`${rootContent}\n    <Flow steps={{a: 1}} />`));
  assert.ok(warningsOf(objectSteps).includes('PROP_EXPECTS_ARRAY'));

  const arraySteps = validateMdxSource(doc(`${rootContent}\n    <Flow steps={[{title: 'a'}]} />`));
  assert.ok(!warningsOf(arraySteps).includes('PROP_EXPECTS_ARRAY'));
});

test('array validation covers table of contents, math variables and chart labels', () => {
  for (const [tag, prop] of [
    ['ScrollToc', 'items'],
    ['MathBlock', 'variables'],
    ['Chart', 'labels']
  ]) {
    const source = `<ScrollDocument><ScrollHeader title="T">intro</ScrollHeader><${tag} ${prop}="nope" /></ScrollDocument>`;
    assert.ok(
      warningsOf(validateMdxSource(source)).includes('PROP_EXPECTS_ARRAY'),
      `${tag}.${prop}`
    );
  }
});

test('math children containing braces are flagged; formula prop is fine', () => {
  const bad = validateMdxSource(doc(`${rootContent}\n    <Math>r_{\\text{ann}}</Math>`));
  assert.ok(warningsOf(bad).includes('MATH_CHILDREN_BRACES'));

  const good = validateMdxSource(doc(`${rootContent}\n    <Math formula="r_{\\text{ann}} = 1" />`));
  assert.ok(!warningsOf(good).includes('MATH_CHILDREN_BRACES'));
});

test('component samples in inline and fenced code are ignored', () => {
  const source = doc(`${rootContent}
      <Example title="示例">\`<ConceptNode id="idea" level="L2" parent="root">x</ConceptNode>\`</Example>
      <Details summary="more">
\`\`\`mdx
<ConceptNode id="fenced" title="x" level="L2" parent="missing" />
\`\`\`
      </Details>`);
  const result = validateMdxSource(source);
  assert.deepEqual(errorsOf(result), []);
  assert.equal(result.carrier, 'scroll');
});

test('missing relative figure assets warn instead of failing', () => {
  const source = doc(`${rootContent}\n    <Figure src="./missing.png" alt="x" />`);
  const result = validateMdxSource(source, {
    filePath: 'C:/tmp/doc.mdx',
    assetExists: () => false
  });
  assert.ok(warningsOf(result).includes('ASSET_MISSING'));
  assert.deepEqual(errorsOf(result), []);
});

test('strict mode keeps a valid scroll document clean and counts severities', () => {
  const source = doc(rootContent);
  const relaxed = validateMdxSource(source);
  assert.deepEqual(relaxed.diagnostics, []);
  const strict = validateMdxSource(source, { strict: true });
  assert.deepEqual(strict.diagnostics, []);
  assert.deepEqual(countBySeverity(relaxed.diagnostics), { error: 0, warning: 0 });
});

test('strict mode promotes every warning to an error', () => {
  const source = doc(
    '<Figure id="dup" src="./a.png" alt="a" />\n    <Figure id="dup" src="./b.png" alt="b" />'
  );
  const relaxed = validateMdxSource(source);
  assert.ok(warningsOf(relaxed).includes('FIGURE_DUPLICATE_ID'));
  assert.deepEqual(errorsOf(relaxed), []);

  const strict = validateMdxSource(source, { strict: true });
  assert.ok(errorsOf(strict).includes('FIGURE_DUPLICATE_ID'));
  assert.deepEqual(warningsOf(strict), []);
  assert.deepEqual(countBySeverity(strict.diagnostics), { error: 1, warning: 0 });
});

test('data shapes written as prose braces are flagged as MDX expressions', () => {
  const result = validateMdxSource(
    doc(`${rootContent}\n    <Definition>data（{label, value} 数组）</Definition>`)
  );
  assert.ok(warningsOf(result).includes('PROSE_EXPRESSION'));

  const safe = validateMdxSource(
    doc(`${rootContent}\n    <Definition>data（\`{label, value}\` 数组）</Definition>`)
  );
  assert.ok(!warningsOf(safe).includes('PROSE_EXPRESSION'));

  const literals = validateMdxSource(doc(`${rootContent}\n    <Flow steps={[{title: 'a'}]} />`));
  assert.ok(!warningsOf(literals).includes('PROSE_EXPRESSION'));
});

test('leading frontmatter is flagged because MDX renders it as text', () => {
  const withFm = validateMdxSource(`---\ntitle: doc\n---\n\n${doc(rootContent)}`);
  assert.ok(warningsOf(withFm).includes('FRONTMATTER_UNSUPPORTED'));

  const without = validateMdxSource(doc(rootContent));
  assert.ok(!warningsOf(without).includes('FRONTMATTER_UNSUPPORTED'));
});

test('detectFeatures reports which optional renderers a document needs', () => {
  const proseOnly = detectFeatures(
    `<ScrollDocument><ScrollProse>一段话</ScrollProse></ScrollDocument>`
  );
  assert.deepEqual(proseOnly, { math: false, pele: false });

  const mathOnly = detectFeatures(`${doc(rootContent)}\n  <MathBlock formula="E = mc^2" />`);
  assert.deepEqual(mathOnly, { math: true, pele: false });

  const both = detectFeatures(`${doc(rootContent)}\n  <Mermaid chart="flowchart LR; A-->B" />`);
  assert.deepEqual(both, { math: false, pele: true });

  const inlineMath = detectFeatures(
    `${doc(rootContent)}\n  <Overview>符号 <Math>x</Math> 表示变量。</Overview>`
  );
  assert.equal(inlineMath.math, true);
});

test('detectFeatures ignores samples inside code fences and inline code', () => {
  const fenced = detectFeatures(
    `${doc(rootContent)}\n\n\`\`\`mdx\n<Mermaid chart="flowchart LR; A-->B" />\n<MathBlock formula="E = mc^2" />\n\`\`\``
  );
  assert.deepEqual(fenced, { math: false, pele: false });

  const inline = detectFeatures(
    `${doc(rootContent)}\n  <Definition>写作 \`<Mermaid>\` 表示图表节点。</Definition>`
  );
  assert.equal(inline.pele, false);
});

test('extractPageTitle reads the tab title from the carrier shell', () => {
  assert.equal(extractPageTitle(doc(rootContent)), 'T');
  assert.equal(
    extractPageTitle(
      '<ScrollDocument>\n  <ScrollHeader title="用概念模型组织一次技术判断">intro</ScrollHeader>\n</ScrollDocument>'
    ),
    '用概念模型组织一次技术判断'
  );

  // Expression titles and missing shells fall back to null so the build keeps
  // the carrier's default <title>.
  assert.equal(
    extractPageTitle(
      '<ScrollDocument><ScrollHeader title={dynamic}>x</ScrollHeader></ScrollDocument>'
    ),
    null
  );
  assert.equal(
    extractPageTitle('<ScrollDocument>\n  <ScrollProse>没有标题</ScrollProse>\n</ScrollDocument>'),
    null
  );
});

test('extractPageTitle decodes JSX entities without double-decoding', () => {
  assert.equal(
    extractPageTitle(
      '<ScrollDocument><ScrollHeader title="A &amp; B">x</ScrollHeader></ScrollDocument>'
    ),
    'A & B'
  );
  assert.equal(
    extractPageTitle(
      '<ScrollDocument><ScrollHeader title="&amp;lt;">x</ScrollHeader></ScrollDocument>'
    ),
    '&lt;'
  );
});

test('analyzeMdxSource agrees with validateMdxSource, extractPageTitle and detectFeatures', () => {
  const both = `${doc(rootContent)}\n  <Mermaid chart="flowchart LR; A-->B" />\n  <Math>x</Math>`;
  const analyzed = analyzeMdxSource(both);
  assert.deepEqual(
    { carrier: analyzed.carrier, stats: analyzed.stats, diagnostics: analyzed.diagnostics },
    validateMdxSource(both)
  );
  assert.equal(analyzed.title, extractPageTitle(both));
  assert.deepEqual(analyzed.features, detectFeatures(both));

  // Entity-decoded titles and code-fence samples follow the same rules as the
  // standalone helpers: the fenced <Mermaid> does not count as usage.
  const fenced = `<ScrollDocument>\n  <ScrollHeader title="A &amp; B">x</ScrollHeader>\n\n\`\`\`mdx\n<Mermaid chart="flowchart LR; A-->B" />\n\`\`\`\n</ScrollDocument>`;
  const fencedAnalyzed = analyzeMdxSource(fenced);
  assert.equal(fencedAnalyzed.title, 'A & B');
  assert.deepEqual(fencedAnalyzed.features, { math: false, pele: false });
});

test('analyzeMdxSource takes the title from the first ScrollHeader only', () => {
  const source =
    '<ScrollDocument><ScrollHeader title={dynamic}>x</ScrollHeader><ScrollHeader title="second">y</ScrollHeader></ScrollDocument>';
  assert.equal(analyzeMdxSource(source).title, null);
  assert.equal(analyzeMdxSource(source).title, extractPageTitle(source));
});

test('an empty self-closing FailureMode is flagged', () => {
  const empty = validateMdxSource(doc(`${rootContent}\n    <FailureMode />`));
  assert.ok(warningsOf(empty).includes('FAILURE_MODE_EMPTY'));

  const filled = validateMdxSource(doc(`${rootContent}\n    <FailureMode symptom="崩溃" />`));
  assert.ok(!warningsOf(filled).includes('FAILURE_MODE_EMPTY'));
});

test('ScrollToc is registered (it is exported and documented as authorable)', () => {
  assert.ok(KNOWN_COMPONENT_SET.has('ScrollToc'));
  const result = validateMdxSource(
    `<ScrollDocument>\n  <ScrollToc />\n  <ScrollHeader title="T">intro</ScrollHeader>\n  <ScrollSection title="A"><ScrollProse>p</ScrollProse></ScrollSection>\n</ScrollDocument>`
  );
  assert.ok(!errorsOf(result).includes('UNKNOWN_COMPONENT'));
});

test('figure ids and FigureRef are cross-checked', () => {
  const ok = validateMdxSource(
    doc(`${rootContent}
    <Figure id="arch" src="./assets/sample-diagram.svg" caption="c" />
    见 <FigureRef id="arch" />`)
  );
  assert.deepEqual(
    warningsOf(ok).filter(code => code.startsWith('FIGURE')),
    []
  );

  assert.ok(
    warningsOf(validateMdxSource(doc(`${rootContent}\n    <FigureRef id="ghost" />`))).includes(
      'FIGURE_REF_UNRESOLVED'
    )
  );
  assert.ok(
    warningsOf(validateMdxSource(doc(`${rootContent}\n    <FigureRef />`))).includes(
      'FIGURE_REF_MISSING_ID'
    )
  );
  assert.ok(
    warningsOf(
      validateMdxSource(
        doc(
          `${rootContent}\n    <Figure id="arch" src="./a.png" />\n    <Figure id="arch" src="./b.png" />`
        )
      )
    ).includes('FIGURE_DUPLICATE_ID')
  );
});

test('remote images warn that they need the network', () => {
  const result = validateMdxSource(
    doc(`${rootContent}\n    <Figure src="https://example.com/a.png" />`)
  );
  assert.ok(warningsOf(result).includes('ASSET_REMOTE'));
});

test('a large inlined asset warns, a small one does not', () => {
  const source = doc(`${rootContent}\n    <Figure src="./assets/big.png" />`);
  const base = { filePath: 'x.mdx', inlineAssets: true, assetExists: () => true };
  assert.ok(
    warningsOf(validateMdxSource(source, { ...base, assetSize: () => 2 * 1024 * 1024 })).includes(
      'ASSET_LARGE'
    )
  );
  assert.ok(
    !warningsOf(validateMdxSource(source, { ...base, assetSize: () => 1024 })).includes(
      'ASSET_LARGE'
    )
  );

  const perImage = doc(`${rootContent}\n    <Figure src="./assets/big.png" inline={true} />`);
  assert.ok(
    warningsOf(
      validateMdxSource(perImage, {
        filePath: 'x.mdx',
        inlineAssets: false,
        assetExists: () => true,
        assetSize: () => 2 * 1024 * 1024
      })
    ).includes('ASSET_LARGE')
  );

  const linked = doc(`${rootContent}\n    <Figure src="./assets/big.png" inline={false} />`);
  assert.ok(
    !warningsOf(
      validateMdxSource(linked, {
        filePath: 'x.mdx',
        inlineAssets: true,
        assetExists: () => true,
        assetSize: () => 2 * 1024 * 1024
      })
    ).includes('ASSET_LARGE')
  );
});

test('RelationMap item types are checked against the relation whitelist', () => {
  const bad = validateMdxSource(
    doc(`${rootContent}\n    <RelationMap items={[{from:'A',type:'supports',to:'B'}]} />`)
  );
  assert.ok(warningsOf(bad).includes('UNKNOWN_RELATION_TYPE'));

  const good = validateMdxSource(
    doc(`${rootContent}\n    <RelationMap items={[{from:'A',type:'implements',to:'B'}]} />`)
  );
  assert.ok(!warningsOf(good).includes('UNKNOWN_RELATION_TYPE'));
});
