const test = require('node:test');
const assert = require('node:assert/strict');

const core = require('../tracker-core.js');

const NOW = '2026-10-31T12:00:00Z';

test('ships the curated opportunities plus the generated Sessionize catalog', () => {
  assert.equal(core.SEED_OPPORTUNITIES.length > 100, true);
  assert.deepEqual(
    core.SEED_OPPORTUNITIES.slice(0, 11).map(({name, eventDate, deadlineDate}) => ({name, eventDate, deadlineDate})),
    [
      {name: 'Data Saturday Denmark 2027', eventDate: '2027-01-30', deadlineDate: '2026-11-14'},
      {name: 'TDX 2027', eventDate: '2027-03-10', deadlineDate: '2026-11-16'},
      {name: 'FABCON & SQLCON 2027', eventDate: '2027-03-08', deadlineDate: '2026-11-22'},
      {name: 'AzureDay Poland 2027', eventDate: '2027-03-11', deadlineDate: '2026-11-30'},
      {name: 'AI Context New York', eventDate: '2027-03-16', deadlineDate: '2027-01-04'},
      {name: 'Optimized AI Conference 2027', eventDate: '2027-03-31', deadlineDate: '2027-02-28'},
      {name: 'Cloud & Code Oost', eventDate: '2027-02-01', deadlineDate: '2027-09-22'},
      {name: 'DataTune 2027', eventDate: '2027-03-12', deadlineDate: '2026-11-15'},
      {name: 'dreamOlé 2027', eventDate: '2027-03-12', deadlineDate: '2026-12-15'},
      {name: 'STARWEST 2027', eventDate: '2027-09-19', deadlineDate: '2027-01-31'},
      {name: 'Copilotverse Global User Group', eventDate: '2026-12-18', deadlineDate: '2026-12-18'},
    ]
  );
});

test('classifies every tracked CFP as open on 2026-10-31', () => {
  const states = core.SEED_OPPORTUNITIES.map(item => core.deadlineState(item.deadlineDate, NOW));
  assert.equal(states.every(state => state.days >= 0), true);
  assert.equal(states.some(state => state.key === 'passed'), false);
});

test('classifies date-only deadlines without time-of-day drift', () => {
  assert.equal(core.deadlineState('2026-10-30', NOW).key, 'passed');
  assert.equal(core.deadlineState('2026-10-31', NOW).key, 'today');
  assert.equal(core.deadlineState('2026-11-01', NOW).key, 'critical');
  assert.equal(core.deadlineState('2026-11-20', NOW).key, 'soon');
  assert.equal(core.deadlineState('2027-02-01', NOW).key, 'later');
});

test('matches talks deterministically and explains the score', () => {
  const result = core.matchTalk(core.SEED_OPPORTUNITIES[0], core.SEED_TALKS[0]);
  assert.equal(result.score, 85);
  assert.deepEqual(result.reasons, ['Agentic AI topic match', 'Azure/cloud relevance', 'Developer audience', 'Demo ready']);
});

test('search and filters combine with logical AND', () => {
  const changed = core.SEED_OPPORTUNITIES.map((item, index) => ({...item, status: index === 0 ? 'Drafting' : 'Not started'}));
  const result = core.filterOpportunities(changed, {search: 'cloud', status: 'Drafting', deadline: 'soon'}, NOW);
  assert.deepEqual(result.map(item => item.id), ['data-saturday-denmark-2027']);
});

test('CSV export round-trips commas, quotes, multiline text, and unicode', () => {
  const item = {...core.SEED_OPPORTUNITIES[0], notes: 'Agentic Systems, "Real World"\nRésumé'};
  const csv = core.toCsv([item]);
  assert.match(csv, /"Agentic Systems, ""Real World""\r?\nRésumé"/);
  assert.equal(csv.trimEnd().split(/\r?\n/).length, 3);
});

test('empty persisted opportunities are not reseeded', () => {
  const storage = {getItem: () => JSON.stringify({version: 5, opportunities: [], talks: [], dismissedIds: core.SEED_OPPORTUNITIES.map(item => item.id)})};
  const state = core.loadState(storage);
  assert.deepEqual(state.opportunities, []);
  assert.deepEqual(state.talks, []);
});

test('catalog refresh adds new CFPs without overriding status or resurrecting dismissals', () => {
  const first = {...core.SEED_OPPORTUNITIES[0], status: 'Drafting'};
  const dismissed = core.SEED_OPPORTUNITIES[1].id;
  const storage = {getItem: () => JSON.stringify({version: 5, opportunities: [first], talks: [], dismissedIds: [dismissed]})};
  const state = core.loadState(storage);
  assert.equal(state.opportunities.find(item => item.id === first.id).status, 'Drafting');
  assert.equal(state.opportunities.some(item => item.id === dismissed), false);
  assert.equal(state.opportunities.some(item => item.id === core.SEED_OPPORTUNITIES[2].id), true);
});

test('active-only view removes opportunities once their deadline passes', () => {
  const items = [...core.SEED_OPPORTUNITIES, {id: 'closed', deadlineDate: '2026-10-30'}];
  const active = core.activeOpportunities(items, NOW);
  assert.equal(active.length, core.SEED_OPPORTUNITIES.length);
  assert.equal(active.some(item => item.id === 'closed'), false);
});

test('includes verified LinkedIn speaker leads with future deadlines', () => {
  const linkedIn = core.SEED_OPPORTUNITIES.filter(item => item.sourceType === 'LinkedIn lead');
  assert.equal(linkedIn.length, 3);
  assert.equal(linkedIn.every(item => item.sourceUrl.includes('linkedin.com')), true);
  assert.equal(linkedIn.every(item => core.deadlineState(item.deadlineDate, NOW).days >= 0), true);
});

test('filters LinkedIn speaker leads separately from official CFPs', () => {
  const linkedIn = core.filterOpportunities(core.SEED_OPPORTUNITIES, {source: 'LinkedIn lead'}, NOW);
  assert.equal(linkedIn.length, 3);
  assert.equal(linkedIn.every(item => item.sourceType === 'LinkedIn lead'), true);
});

test('includes the signed-in Sessionize recommendation', () => {
  const recommendations = core.SEED_OPPORTUNITIES.filter(item => item.sourceType === 'Sessionize recommendation');
  assert.deepEqual(recommendations.map(item => item.name), ['Copilotverse Global User Group']);
  assert.equal(recommendations[0].sourceUrl.includes('community.powerplatform.com'), true);
});

test('marks verified travel-sponsored opportunities as funded', () => {
  const sponsored = core.SEED_OPPORTUNITIES.filter(item => item.travelSupport === 'Travel sponsored');
  assert.equal(sponsored.some(item => item.name === 'FABCON & SQLCON 2027'), true);
  assert.equal(sponsored.some(item => item.name === 'AzureDay Poland 2027'), true);
  assert.equal(sponsored.every(item => item.travelDetails.length > 10), true);
});

test('merges the generated Confs.tech catalog alongside Sessionize', () => {
  const confstech = core.SEED_OPPORTUNITIES.filter(item => item.sourceType === 'Confs.tech CFP');
  assert.equal(confstech.length > 0, true);
  assert.equal(confstech.every(item => Array.isArray(item.topics) && item.topics.length > 0), true);
});

test('ships a source map of CFP discovery platforms and travel-grant programs', () => {
  assert.equal(core.SEED_SOURCES.length >= 12, true);
  assert.equal(core.SEED_SOURCES.every(item => item.id && item.name && item.url && item.category), true);
  const discovery = core.SEED_SOURCES.filter(item => item.category === 'CFP discovery platform');
  const grants = core.SEED_SOURCES.filter(item => item.category === 'Travel grant program');
  assert.equal(discovery.length >= 7, true);
  assert.equal(grants.length >= 5, true);
  assert.deepEqual(
    discovery.map(item => item.name).sort(),
    ['CFP Land', 'CallingAllPapers', 'Confs.tech', 'Microsoft Tech Community', 'NDC Conferences', 'PaperCall', 'Sessionize'].sort()
  );
  assert.deepEqual(
    grants.map(item => item.name).sort(),
    ['Apache Software Foundation (TAC)', 'CNCF', 'Google Developer Community', 'Linux Foundation Events', 'PyCon US Financial Assistance'].sort()
  );
});

test('reconciles saved source check-in state across reloads without losing new catalog entries', () => {
  const storage = {
    data: JSON.stringify({
      version: 5,
      opportunities: core.SEED_OPPORTUNITIES,
      talks: core.SEED_TALKS,
      dismissedIds: [],
      sources: [{id: 'sessionize', name: 'Sessionize', category: 'CFP discovery platform', url: 'https://sessionize.com/', purpose: 'x', notes: '', lastCheckedAt: '2026-11-20T00:00:00.000Z'}]
    }),
    getItem() { return this.data; },
    setItem(_key, value) { this.data = value; }
  };
  const state = core.loadState(storage);
  const sessionize = state.sources.find(item => item.id === 'sessionize');
  assert.equal(sessionize.lastCheckedAt, '2026-11-20T00:00:00.000Z');
  assert.equal(state.sources.length, core.SEED_SOURCES.length);
  const confsTech = state.sources.find(item => item.id === 'confs-tech');
  assert.equal(confsTech.lastCheckedAt, null);
});

test('ships an evidence-backed agent-swarm talk from the shared resources', () => {
  const talk = core.SEED_TALKS.find(item => item.id === 'scaling-agent-swarms');
  assert.ok(talk);
  assert.match(talk.title, /agent swarms/i);
  assert.equal(talk.stage, 'Draft');
  assert.equal(talk.resources.length, 3);
  assert.deepEqual(
    talk.resources.map(item => item.url),
    [
      'https://www.linkedin.com/posts/pourshahid_aiagents-multiagent-eda-share-7532082040792416256-NsDt/',
      'https://huggingfaceswarms-scaling-swarms.hf.space/',
      'https://x.com/katelyn_lesse/article/2114542280535318557'
    ]
  );
  assert.equal(talk.takeaways.length >= 4, true);
});

test('catalog refresh adds new seed talks to an older saved tracker', () => {
  const oldTalks = core.SEED_TALKS.filter(item => item.id !== 'scaling-agent-swarms');
  const storage = {
    getItem: () => JSON.stringify({
      version: 5,
      opportunities: core.SEED_OPPORTUNITIES,
      talks: oldTalks,
      dismissedIds: [],
      sources: []
    })
  };
  const state = core.loadState(storage);
  assert.equal(state.talks.some(item => item.id === 'scaling-agent-swarms'), true);
});
