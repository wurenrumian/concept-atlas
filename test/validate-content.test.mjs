import test from 'node:test';
import assert from 'node:assert/strict';
import {
  validateMdxSource,
  countBySeverity,
  detectFeatures,
  extractPageTitle,
  KNOWN_COMPONENT_SET
} from '../src/model/validate-content.js';

const errorsOf = result =>
  result.diagnostics.filter(item => item.severity === 'error').map(item => item.code);
const warningsOf = result =>
  result.diagnostics.filter(item => item.severity === 'warning').map(item => item.code);

const atlas = body =>
  `<ExplainPage id="p" title="T" summary="S">\n  <ConceptGraph root="root">\n${body}\n  </ConceptGraph>\n</ExplainPage>`;

const rootNode = `    <ConceptNode id="root" title="根" level="L0" summary="根">
      <Definition>定义。</Definition>
    </ConceptNode>`;

test('a valid atlas document only warns about the deprecation', () => {
  const result = validateMdxSource(atlas(rootNode));
  assert.equal(result.carrier, 'atlas');
  assert.deepEqual(errorsOf(result), []);
  assert.deepEqual(warningsOf(result), ['ATLAS_DEPRECATED']);
  assert.equal(result.stats.nodes, 1);
});

test('scroll documents do not warn about the atlas deprecation', () => {
  const source = `<ScrollDocument>\n  <ScrollHeader title="T">intro</ScrollHeader>\n  <ScrollSection title="A"><ScrollProse>p</ScrollProse></ScrollSection>\n</ScrollDocument>`;
  assert.ok(!warningsOf(validateMdxSource(source)).includes('ATLAS_DEPRECATED'));
});

test('a valid scroll document has no diagnostics', () => {
  const source = `<ScrollDocument>\n  <ScrollHeader title="T">intro</ScrollHeader>\n  <ScrollSection title="A"><ScrollProse>p</ScrollProse></ScrollSection>\n  <ScrollSection title="B"><ScrollProse>p</ScrollProse></ScrollSection>\n</ScrollDocument>`;
  const result = validateMdxSource(source);
  assert.equal(result.carrier, 'scroll');
  assert.deepEqual(result.diagnostics, []);
});

test('unknown component names are errors, known names are not', () => {
  const bad = validateMdxSource(atlas(`${rootNode}\n    <ConceptNoed id="x" />`));
  assert.ok(errorsOf(bad).includes('UNKNOWN_COMPONENT'));

  const good = validateMdxSource(atlas(`${rootNode}\n    <Insight>ok</Insight>`));
  assert.deepEqual(errorsOf(good), []);
  assert.ok(KNOWN_COMPONENT_SET.has('Insight'));
});

test('concept graph integrity: duplicate id, missing parent, unresolved refs and relations', () => {
  const source = atlas(`    <ConceptNode id="root" title="根" level="L0" summary="根">
      <Definition>定义。</Definition>
      <Children><ConceptRef id="ghost" /></Children>
    </ConceptNode>
    <ConceptNode id="root" title="dup" level="L2" parent="nope">
      <Overview>dup</Overview>
    </ConceptNode>
    <Relation from="root" to="ghost" type="uses" label="使用" />`);
  const result = validateMdxSource(source);
  const errors = errorsOf(result);
  assert.ok(errors.includes('DUPLICATE_NODE_ID'));
  assert.ok(errors.includes('MISSING_PARENT'));
  assert.ok(errors.includes('REF_UNRESOLVED'));
  assert.ok(errors.includes('RELATION_TO_UNRESOLVED'));
});

test('graph root must resolve', () => {
  const result = validateMdxSource(atlas(rootNode).replace('root="root"', 'root="missing"'));
  assert.ok(errorsOf(result).includes('GRAPH_ROOT_UNRESOLVED'));
});

test('carrier errors: missing, conflict, and mode mismatch', () => {
  assert.ok(
    errorsOf(validateMdxSource('<ConceptNode id="a" title="a" level="L0" summary="s" />')).includes(
      'CARRIER_MISSING'
    )
  );

  const conflict = validateMdxSource(
    `<ExplainPage id="p" title="T" summary="S"><ConceptGraph root="r"><ConceptNode id="r" title="r" level="L0" summary="s"><Definition>d</Definition></ConceptNode></ConceptGraph><ScrollDocument><ScrollHeader title="T">x</ScrollHeader></ScrollDocument></ExplainPage>`
  );
  assert.ok(errorsOf(conflict).includes('CARRIER_CONFLICT'));

  const mismatch = validateMdxSource(atlas(rootNode), { mode: 'scroll' });
  assert.ok(errorsOf(mismatch).includes('CARRIER_MODE_MISMATCH'));
});

test('array props accept arrays and reject strings or non-array expressions', () => {
  const stringSteps = validateMdxSource(atlas(`${rootNode}\n    <Flow steps="nope" />`));
  assert.ok(warningsOf(stringSteps).includes('PROP_EXPECTS_ARRAY'));

  const objectSteps = validateMdxSource(atlas(`${rootNode}\n    <Flow steps={{a: 1}} />`));
  assert.ok(warningsOf(objectSteps).includes('PROP_EXPECTS_ARRAY'));

  const arraySteps = validateMdxSource(atlas(`${rootNode}\n    <Flow steps={[{title: 'a'}]} />`));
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
  const bad = validateMdxSource(atlas(`${rootNode}\n    <Math>r_{\\text{ann}}</Math>`));
  assert.ok(warningsOf(bad).includes('MATH_CHILDREN_BRACES'));

  const good = validateMdxSource(atlas(`${rootNode}\n    <Math formula="r_{\\text{ann}} = 1" />`));
  assert.ok(!warningsOf(good).includes('MATH_CHILDREN_BRACES'));
});

test('component samples in inline and fenced code are ignored', () => {
  const source = atlas(`${rootNode}
      <Example title="示例">\`<ConceptNode id="idea" level="L2" parent="root">x</ConceptNode>\`</Example>
      <Details summary="more">
\`\`\`mdx
<ConceptNode id="fenced" title="x" level="L2" parent="missing" />
\`\`\`
      </Details>`);
  const result = validateMdxSource(source);
  assert.deepEqual(errorsOf(result), []);
  assert.equal(result.stats.nodes, 1);
});

test('missing relative figure assets warn instead of failing', () => {
  const source = atlas(`${rootNode}\n    <Figure src="./missing.png" alt="x" />`);
  const result = validateMdxSource(source, {
    filePath: 'C:/tmp/doc.mdx',
    assetExists: () => false
  });
  assert.ok(warningsOf(result).includes('ASSET_MISSING'));
  assert.deepEqual(errorsOf(result), []);
});

test('strict mode promotes structural warnings to errors and counts severities', () => {
  const source = atlas(`    <ConceptNode id="root" title="根" level="L1" summary="根">
      <Definition>定义。</Definition>
    </ConceptNode>`);
  const relaxed = validateMdxSource(source);
  assert.ok(warningsOf(relaxed).includes('NO_ROOT_LEVEL'));
  const strict = validateMdxSource(source, { strict: true });
  assert.ok(errorsOf(strict).includes('NO_ROOT_LEVEL'));
  assert.equal(countBySeverity(relaxed.diagnostics).error, 0);
});

test('relation type and label are checked', () => {
  const result = validateMdxSource(
    atlas(`${rootNode}
    <ConceptNode id="other" title="other" level="L1" parent="root"><Overview>o</Overview></ConceptNode>
    <Relation from="root" to="other" type="supports" />`)
  );
  const warnings = warningsOf(result);
  assert.ok(warnings.includes('UNKNOWN_RELATION_TYPE'));
  assert.ok(warnings.includes('RELATION_MISSING_LABEL'));
});

test('data shapes written as prose braces are flagged as MDX expressions', () => {
  const result = validateMdxSource(
    atlas(`${rootNode}\n    <Definition>data（{label, value} 数组）</Definition>`)
  );
  assert.ok(warningsOf(result).includes('PROSE_EXPRESSION'));

  const safe = validateMdxSource(
    atlas(`${rootNode}\n    <Definition>data（\`{label, value}\` 数组）</Definition>`)
  );
  assert.ok(!warningsOf(safe).includes('PROSE_EXPRESSION'));

  const literals = validateMdxSource(atlas(`${rootNode}\n    <Flow steps={[{title: 'a'}]} />`));
  assert.ok(!warningsOf(literals).includes('PROSE_EXPRESSION'));
});

test('leading frontmatter is flagged because MDX renders it as text', () => {
  const withFm = validateMdxSource(`---\ntitle: doc\n---\n\n${atlas(rootNode)}`);
  assert.ok(warningsOf(withFm).includes('FRONTMATTER_UNSUPPORTED'));

  const without = validateMdxSource(atlas(rootNode));
  assert.ok(!warningsOf(without).includes('FRONTMATTER_UNSUPPORTED'));
});

test('detectFeatures reports which optional renderers a document needs', () => {
  const proseOnly = detectFeatures(
    `<ScrollDocument><ScrollProse>一段话</ScrollProse></ScrollDocument>`
  );
  assert.deepEqual(proseOnly, { math: false, pele: false });

  const mathOnly = detectFeatures(`${atlas(rootNode)}\n  <MathBlock formula="E = mc^2" />`);
  assert.deepEqual(mathOnly, { math: true, pele: false });

  const both = detectFeatures(`${atlas(rootNode)}\n  <Mermaid chart="flowchart LR; A-->B" />`);
  assert.deepEqual(both, { math: false, pele: true });

  const inlineMath = detectFeatures(
    `${atlas(rootNode)}\n  <Overview>符号 <Math>x</Math> 表示变量。</Overview>`
  );
  assert.equal(inlineMath.math, true);
});

test('detectFeatures ignores samples inside code fences and inline code', () => {
  const fenced = detectFeatures(
    `${atlas(rootNode)}\n\n\`\`\`mdx\n<Mermaid chart="flowchart LR; A-->B" />\n<MathBlock formula="E = mc^2" />\n\`\`\``
  );
  assert.deepEqual(fenced, { math: false, pele: false });

  const inline = detectFeatures(
    `${atlas(rootNode)}\n  <Definition>写作 \`<Mermaid>\` 表示图表节点。</Definition>`
  );
  assert.equal(inline.pele, false);
});

test('extractPageTitle reads the tab title from the carrier shell', () => {
  assert.equal(extractPageTitle(atlas(rootNode)), 'T');
  assert.equal(
    extractPageTitle(
      '<ScrollDocument>\n  <ScrollHeader title="用概念模型组织一次技术判断">intro</ScrollHeader>\n</ScrollDocument>'
    ),
    '用概念模型组织一次技术判断'
  );

  // Expression titles and missing shells fall back to null so the build keeps
  // the carrier's default <title>.
  assert.equal(
    extractPageTitle('<ExplainPage id="p" title={dynamic} summary="S"></ExplainPage>'),
    null
  );
  assert.equal(
    extractPageTitle('<ScrollDocument>\n  <ScrollProse>没有标题</ScrollProse>\n</ScrollDocument>'),
    null
  );
});

test('extractPageTitle decodes JSX entities without double-decoding', () => {
  assert.equal(
    extractPageTitle('<ExplainPage id="p" title="A &amp; B" summary="S"></ExplainPage>'),
    'A & B'
  );
  assert.equal(
    extractPageTitle('<ExplainPage id="p" title="&amp;lt;" summary="S"></ExplainPage>'),
    '&lt;'
  );
});

test('node kind is validated against the registry', () => {
  const valid = validateMdxSource(
    atlas(`    <ConceptNode id="root" title="根" level="L0" kind="system" summary="根">
      <Definition>定义。</Definition>
    </ConceptNode>`)
  );
  assert.deepEqual(warningsOf(valid), ['ATLAS_DEPRECATED']);

  const invalid = validateMdxSource(
    atlas(`    <ConceptNode id="root" title="根" level="L0" kind="bogus" summary="根">
      <Definition>定义。</Definition>
    </ConceptNode>`)
  );
  assert.ok(warningsOf(invalid).includes('UNKNOWN_KIND'));
});

test('mechanism and failure kinds carry opt-in contracts', () => {
  const bareMechanism = validateMdxSource(
    atlas(`    <ConceptNode id="root" title="根" level="L0" kind="mechanism" summary="根">
      <Mechanism>状态如何变化。</Mechanism>
    </ConceptNode>`)
  );
  assert.ok(warningsOf(bareMechanism).includes('MECHANISM_KIND_UNVERIFIED'));

  const verifiedMechanism = validateMdxSource(
    atlas(`    <ConceptNode id="root" title="根" level="L0" kind="mechanism" summary="根">
      <Mechanism>状态如何变化。</Mechanism>
      <Invariant>不变量。</Invariant>
    </ConceptNode>`)
  );
  assert.ok(!warningsOf(verifiedMechanism).includes('MECHANISM_KIND_UNVERIFIED'));

  const bareFailure = validateMdxSource(
    atlas(`    <ConceptNode id="root" title="根" level="L0" kind="failure" summary="根">
      <Boundary>边界。</Boundary>
    </ConceptNode>`)
  );
  assert.ok(warningsOf(bareFailure).includes('FAILURE_KIND_UNSTRUCTURED'));

  const structuredFailure = validateMdxSource(
    atlas(`    <ConceptNode id="root" title="根" level="L0" kind="failure" summary="根">
      <FailureMode symptom="崩溃" cause="布局不一致" evidence="崩溃栈" remedy="固定布局" />
    </ConceptNode>`)
  );
  assert.ok(!warningsOf(structuredFailure).includes('FAILURE_KIND_UNSTRUCTURED'));
});

test('an empty self-closing FailureMode is flagged', () => {
  const empty = validateMdxSource(atlas(`${rootNode}\n    <FailureMode />`));
  assert.ok(warningsOf(empty).includes('FAILURE_MODE_EMPTY'));

  const filled = validateMdxSource(atlas(`${rootNode}\n    <FailureMode symptom="崩溃" />`));
  assert.ok(!warningsOf(filled).includes('FAILURE_MODE_EMPTY'));
});

test('strict mode promotes kind contracts to errors', () => {
  const source =
    atlas(`    <ConceptNode id="root" title="根" level="L0" kind="mechanism" summary="根">
      <Mechanism>状态如何变化。</Mechanism>
    </ConceptNode>`);
  const strict = validateMdxSource(source, { strict: true });
  assert.ok(errorsOf(strict).includes('MECHANISM_KIND_UNVERIFIED'));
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
    atlas(`${rootNode}
    <Figure id="arch" src="./assets/sample-diagram.svg" caption="c" />
    见 <FigureRef id="arch" />`)
  );
  assert.deepEqual(
    warningsOf(ok).filter(code => code.startsWith('FIGURE')),
    []
  );

  assert.ok(
    warningsOf(validateMdxSource(atlas(`${rootNode}\n    <FigureRef id="ghost" />`))).includes(
      'FIGURE_REF_UNRESOLVED'
    )
  );
  assert.ok(
    warningsOf(validateMdxSource(atlas(`${rootNode}\n    <FigureRef />`))).includes(
      'FIGURE_REF_MISSING_ID'
    )
  );
  assert.ok(
    warningsOf(
      validateMdxSource(
        atlas(
          `${rootNode}\n    <Figure id="arch" src="./a.png" />\n    <Figure id="arch" src="./b.png" />`
        )
      )
    ).includes('FIGURE_DUPLICATE_ID')
  );
});

test('remote images warn that they need the network', () => {
  const result = validateMdxSource(
    atlas(`${rootNode}\n    <Figure src="https://example.com/a.png" />`)
  );
  assert.ok(warningsOf(result).includes('ASSET_REMOTE'));
});

test('a large inlined asset warns, a small one does not', () => {
  const source = atlas(`${rootNode}\n    <Figure src="./assets/big.png" />`);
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

  const perImage = atlas(`${rootNode}\n    <Figure src="./assets/big.png" inline={true} />`);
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

  const linked = atlas(`${rootNode}\n    <Figure src="./assets/big.png" inline={false} />`);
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
    atlas(`${rootNode}\n    <RelationMap items={[{from:'A',type:'supports',to:'B'}]} />`)
  );
  assert.ok(warningsOf(bad).includes('UNKNOWN_RELATION_TYPE'));

  const good = validateMdxSource(
    atlas(`${rootNode}\n    <RelationMap items={[{from:'A',type:'implements',to:'B'}]} />`)
  );
  assert.ok(!warningsOf(good).includes('UNKNOWN_RELATION_TYPE'));

  const viaRelation = validateMdxSource(
    atlas(`${rootNode}\n    <Relation from="root" to="root" type="supports" label="x" />`)
  );
  assert.ok(warningsOf(viaRelation).includes('UNKNOWN_RELATION_TYPE'));
});
