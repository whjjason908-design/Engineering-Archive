/* Run with Node, if available. Stubs the DOM builder and exercises the detail action wiring. */
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

async function check() {
  const calls = [];
  const context = vm.createContext({
    assert,
    URLSearchParams,
    S: { detail: { id: 'fictional' }, detailId: null },
    L: (_zh, en) => en,
    h: (tag, props, ...kids) => ({ tag, props, kids }),
    icon: () => null,
    toast: () => {},
    guard: (fn) => fn(),
    api: async (url, data) => {
      calls.push({ url, data });
      if (url.includes('?')) return { profile: null, workbook: true, sheets: ['Run', 'Log'] };
      return url.includes('/open') ? { copy_sha: data.copy_sha } : {};
    },
    dialog: async (_title, body, actions) => {
      assert.ok(actions.some((a) => a.value === 'save'));
      const fields = body.kids.filter((k) => k?.tag === 'label').map((k) => k.kids.at(-1));
      fields[0].value = 'Run';
      fields[1].value = 'A, C';
      return 'save';
    },
    calls,
  });
  const source = fs.readFileSync(path.join(__dirname, '../ea_web/static/js/05-detail.js'), 'utf8');
  vm.runInContext(source, context);
  await vm.runInContext(`
    (async () => {
      const linked = { id: 'a', name: 'readme.txt', present: true };
      const recorded = { id: 'b', name: 'run.xlsx', present: false, saved_copy: { sha256: 'fictional-sha' } };
      const card = { id: 'fictional', revision: 2, attachments: [linked, recorded] };
      const saved = attachmentAction(recorded);
      assert.equal(saved.props.title, 'run.xlsx');
      assert.equal(saved.kids.at(-1), 'Open saved copy');
      await saved.props.onclick();
      assert.equal(calls[0].url, '/api/attachment/open');
      assert.equal(calls[0].data.att, 'b');
      assert.equal(calls[0].data.copy_sha, 'fictional-sha');
      const one = attachmentAction(linked);
      assert.equal(one.kids.at(-1), 'Open original');
      await one.props.onclick();
      assert.equal(calls[1].data.att, 'a');
      await editTableIndex(card, recorded);
      assert.equal(calls[3].url, '/api/attachment/index-profile');
      assert.equal(calls[3].data.revision, 2);
      assert.equal(calls[3].data.profile.sheet, 'Run');
      assert.equal(calls[3].data.profile.columns.join(','), 'A,C');
    })()
  `, context);
}

check().catch((error) => { console.error(error); process.exitCode = 1; });
