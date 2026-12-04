(function () {
  'use strict';
  const core = window.SpeakerTrackerCore;
  const researchUi = window.SpeakerResearchUi;
  const engineClient = window.SpeakerResearchEngineClient;
  let state = core.loadState(localStorage);
  let activeEditId = null;
  let engineRun = {token: 0, controller: null, opportunityId: null};

  const $ = id => document.getElementById(id);
  const els = {
    list: $('opportunityList'), talks: $('talkList'), empty: $('emptyState'), count: $('resultCount'),
    search: $('search'), statusFilter: $('statusFilter'), sourceFilter: $('sourceFilter'), deadlineFilter: $('deadlineFilter'), priorityFilter: $('priorityFilter'), travelFilter: $('travelFilter'), cityFilter: $('cityFilter'), hideOnlineFilter: $('hideOnlineFilter'),
    researchList: $('researchList'), researchSearch: $('researchSearch'), researchCount: $('researchCount'), researchEmpty: $('researchEmpty'),
    enginePanel: $('enginePanel'), engineTitle: $('engineTitle'), engineStatus: $('engineStatus'), engineBody: $('engineBody'), engineRetry: $('engineRetry'), engineCancel: $('engineCancel'),
    sourcesList: $('sourcesList'), sourcesCount: $('sourcesCount'),
    dialog: $('editorDialog'), form: $('opportunityForm'), toast: $('toast')
  };

  function escapeHtml(value) {
    return String(value == null ? '' : value).replace(/[&<>'"]/g, char => ({'&':'&amp;','<':'&lt;','>':'&gt;',"'":'&#39;','"':'&quot;'}[char]));
  }

  function dateLabel(value) {
    if (!value) return 'No date';
    const [y, m, d] = value.split('-').map(Number);
    return new Intl.DateTimeFormat('en-GB', {day:'numeric', month:'short', year:'numeric', timeZone:'UTC'}).format(new Date(Date.UTC(y, m - 1, d)));
  }

  function showToast(message) {
    els.toast.textContent = message;
    els.toast.classList.add('show');
    clearTimeout(showToast.timer);
    showToast.timer = setTimeout(() => els.toast.classList.remove('show'), 2200);
  }

  function persist(message) {
    core.saveState(localStorage, state);
    if (message) showToast(message);
  }

  function statusOptions(selected) {
    return core.STATUSES.map(status => `<option${status === selected ? ' selected' : ''}>${escapeHtml(status)}</option>`).join('');
  }

  function currentFilters() {
    return {search: els.search.value, status: els.statusFilter.value, source: els.sourceFilter.value, deadline: els.deadlineFilter.value, priority: els.priorityFilter.value, travel: els.travelFilter.value, city: els.cityFilter.value, hideOnline: els.hideOnlineFilter.checked};
  }

  function populateCityFilter() {
    const cities = [...new Set(core.activeOpportunities(state.opportunities).map(item => core.extractCity(item.location)).filter(Boolean))].sort((a, b) => a.localeCompare(b));
    const previous = els.cityFilter.value;
    els.cityFilter.innerHTML = '<option value="all">All cities</option>' + cities.map(city => `<option value="${escapeHtml(city)}">${escapeHtml(city)}</option>`).join('');
    els.cityFilter.value = cities.includes(previous) ? previous : 'all';
  }

  function renderMetrics() {
    const active = core.activeOpportunities(state.opportunities);
    const deadlines = active.map(item => core.deadlineState(item.deadlineDate));
    $('metricOpen').textContent = active.length;
    $('metricSoon').textContent = deadlines.filter(x => x.days !== null && x.days <= 21).length;
    $('metricDrafting').textContent = active.filter(x => x.status === 'Drafting').length;
    $('metricSubmitted').textContent = active.filter(x => x.status === 'Submitted').length;
  }

  function cardHtml(item) {
    const deadline = core.deadlineState(item.deadlineDate);
    const match = core.bestTalk(item, state.talks);
    const resolution = core.resolveOpportunityResearch(item, state.talks);
    const hasResearch = resolution.kind === 'researched';
    const sourceType = item.sourceType || 'Official CFP';
    const sourceClass = sourceType === 'LinkedIn lead' ? 'linkedin' : sourceType === 'Confs.tech CFP' ? 'confstech' : sourceType.startsWith('Sessionize') ? 'sessionize' : '';
    const travel = core.inferTravelSupport(item);
    const travelClass = travel === 'Travel sponsored' ? 'funded' : travel === 'Partial / conditional' ? 'partial' : travel === 'Not covered' ? 'unfunded' : 'neutral';
    const actionLabel = sourceType === 'LinkedIn lead' ? 'View LinkedIn' : sourceType === 'Sessionize recommendation' ? 'Open group' : 'Open CFP';
    return `<article class="opportunity-card" data-testid="opportunity-item" data-record-id="${escapeHtml(item.id)}">
      <div class="opportunity-title"><span class="priority-dot ${escapeHtml(item.priority)}" aria-hidden="true"></span><div><div class="record-badges"><span class="source-badge ${sourceClass}">${escapeHtml(sourceType)}</span><span class="travel-badge ${travelClass}">${travel === 'Travel sponsored' ? 'Trip sponsored' : escapeHtml(travel)}</span>${hasResearch ? '<span class="research-badge">Research ready</span>' : ''}</div><h3>${escapeHtml(item.name)}</h3><p>${escapeHtml(item.category)} · ${escapeHtml(item.location)} · event ${dateLabel(item.eventDate)}</p></div></div>
      <div class="status-cell"><span class="label">Application</span><select class="status-select" data-status-id="${escapeHtml(item.id)}" aria-label="Application status for ${escapeHtml(item.name)}">${statusOptions(item.status)}</select></div>
      <div class="deadline"><span class="label">CFP deadline</span><strong>${dateLabel(item.deadlineDate)}</strong><span class="deadline-badge ${deadline.key}">${escapeHtml(deadline.label)}</span></div>
      <div class="card-actions"><a class="primary cfp-link" href="${escapeHtml(researchUi.safeUrl(item.sourceUrl))}" target="_blank" rel="noopener noreferrer">${actionLabel}</a>${hasResearch ? `<button class="quiet research-button" data-research-id="${escapeHtml(item.id)}" type="button">Research</button>` : `<a class="quiet research-topic-link" data-testid="research-topic" href="${escapeHtml(topicSearchUrl(item))}" target="_blank" rel="noopener noreferrer">Research topic</a>`}<button class="quiet engine-button" data-engine-id="${escapeHtml(item.id)}" data-testid="engine-research" type="button">AI research</button><button class="quiet edit-button" data-edit-id="${escapeHtml(item.id)}" data-testid="edit-opportunity" type="button">Edit</button></div>
      <div class="talk-match"><span class="label">Best talk match</span>${match ? `<strong>${escapeHtml(match.talk.title)} <span class="score">${match.score}%</span></strong><small>${escapeHtml(match.reasons.slice(0,2).join(' · '))}</small>` : '<strong>No talk idea yet</strong>'}</div>
      <div class="next-action"><span><b>Travel:</b> ${escapeHtml(item.travelDetails || travel)}</span><span><b>Next:</b> ${escapeHtml(item.nextAction || 'Choose a next action.')}</span></div>
    </article>`;
  }

  function renderTalks() {
    els.talks.innerHTML = state.talks.map(talk => {
      const takeaways = (talk.takeaways || []).map(item => `<li>${escapeHtml(item)}</li>`).join('');
      const resources = (talk.resources || []).map(item => `<a href="${escapeHtml(researchUi.safeUrl(item.url))}" target="_blank" rel="noopener noreferrer">${escapeHtml(item.label)}</a>`).join('');
      return `<article class="talk-card"><p class="kicker">${escapeHtml(talk.stage.toUpperCase())}${talk.demoReady ? ' · DEMO READY' : ''}</p><h3>${escapeHtml(talk.title)}</h3><p>${escapeHtml(talk.pitch)}</p><div class="chips">${talk.topics.map(topic => `<span class="chip">${escapeHtml(topic)}</span>`).join('')}</div>${takeaways ? `<div class="talk-takeaways"><strong>Audience takeaways</strong><ul>${takeaways}</ul></div>` : ''}${resources ? `<div class="talk-resources"><strong>Evidence pack</strong>${resources}</div>` : ''}</article>`;
    }).join('');
  }

  function renderResearch() {
    const result = researchUi.renderResearchCatalog(core.CONFERENCE_RESEARCH.items, state.talks, els.researchSearch.value);
    els.researchList.innerHTML = result.html;
    els.researchCount.textContent = `${result.count} of ${core.CONFERENCE_RESEARCH.reviewedCount} researched conferences`;
    els.researchEmpty.hidden = result.count !== 0;
  }

  function relativeChecked(value) {
    if (!value) return 'Never checked';
    const days = Math.round((Date.now() - new Date(value).getTime()) / 86400000);
    if (days <= 0) return 'Checked today';
    if (days === 1) return 'Checked yesterday';
    return `Checked ${days} days ago`;
  }

  function sourceCardHtml(source) {
    const stale = !source.lastCheckedAt || (Date.now() - new Date(source.lastCheckedAt).getTime()) > 14 * 86400000;
    return `<article class="source-card" data-testid="source-item" data-source-id="${escapeHtml(source.id)}">
      <div class="source-head"><span class="source-badge">${escapeHtml(source.category)}</span><span class="checked-badge ${stale ? 'stale' : 'fresh'}">${escapeHtml(relativeChecked(source.lastCheckedAt))}</span></div>
      <h3>${escapeHtml(source.name)}</h3>
      <p>${escapeHtml(source.purpose)}</p>
      <div class="source-actions"><a class="quiet" href="${escapeHtml(researchUi.safeUrl(source.url))}" target="_blank" rel="noopener noreferrer">Visit</a><button class="quiet check-source-button" data-check-source-id="${escapeHtml(source.id)}" type="button">Mark checked today</button></div>
    </article>`;
  }

  function renderSources() {
    const sources = state.sources || [];
    els.sourcesList.innerHTML = sources.map(sourceCardHtml).join('');
    els.sourcesCount.textContent = `${sources.length} tracked sources`;
  }

  function markSourceChecked(sourceId) {
    const source = (state.sources || []).find(item => item.id === sourceId);
    if (!source) return;
    source.lastCheckedAt = new Date().toISOString();
    persist('Marked as checked');
    renderSources();
  }

  function activateView(viewId) {
    document.querySelectorAll('.view-tab').forEach(button => {
      const active = button.dataset.view === viewId;
      button.classList.toggle('active', active);
      button.setAttribute('aria-selected', active ? 'true' : 'false');
      button.tabIndex = active ? 0 : -1;
    });
    document.querySelectorAll('.view').forEach(view => {
      const active = view.id === viewId;
      view.classList.toggle('active', active);
      view.hidden = !active;
    });
  }

  function topicSearchUrl(item) {
    const topics = (item.topics || []).slice(0, 3).join(' ');
    const query = `${item.name} ${topics} call for papers topics`.replace(/\s+/g, ' ').trim();
    return `https://www.google.com/search?q=${encodeURIComponent(query)}`;
  }

  function openResearch(opportunityId) {
    els.researchSearch.value = '';
    renderResearch();
    activateView('research');
    const target = document.querySelector(`[data-research-record="${CSS.escape(opportunityId)}"]`);
    if (target) {
      target.tabIndex = -1;
      target.scrollIntoView({block: 'start'});
      target.focus({preventScroll: true});
    }
  }

  function closeEngine() {
    engineRun.controller?.abort();
    engineRun = {token: engineRun.token + 1, controller: null, opportunityId: null};
    els.enginePanel.hidden = true;
    els.enginePanel.dataset.state = 'idle';
    els.engineBody.innerHTML = '';
    els.engineStatus.textContent = '';
  }

  function setEngineError(result) {
    els.enginePanel.dataset.state = 'error';
    els.engineBody.setAttribute('aria-busy', 'false');
    els.engineStatus.textContent = result.message;
    els.engineRetry.hidden = !result.retryable;
    els.engineCancel.hidden = true;
  }

  async function runEngine(opportunityId) {
    const item = state.opportunities.find(opportunity => opportunity.id === opportunityId);
    if (!item) return;
    engineRun.controller?.abort();
    const controller = new AbortController();
    const token = engineRun.token + 1;
    engineRun = {token, controller, opportunityId};
    activateView('research');
    els.enginePanel.hidden = false;
    els.enginePanel.dataset.state = 'loading';
    els.engineTitle.textContent = `Researching ${item.name}`;
    els.engineStatus.textContent = 'Collecting conference history and current public signals. This may take up to 55 seconds.';
    els.engineBody.innerHTML = '';
    els.engineBody.setAttribute('aria-busy', 'true');
    els.engineRetry.hidden = true;
    els.engineCancel.hidden = false;
    els.enginePanel.scrollIntoView({block: 'start'});
    els.enginePanel.focus({preventScroll: true});
    const result = await engineClient.requestReport({opportunity: item, talks: state.talks, signal: controller.signal});
    if (token !== engineRun.token || result.kind === 'cancelled') return;
    if (result.kind === 'error') { setEngineError(result); return; }
    const talksById = Object.fromEntries(state.talks.map(talk => [talk.id, talk]));
    els.enginePanel.dataset.state = result.report.status === 'insufficient_evidence' ? 'insufficient' : 'report';
    els.engineTitle.textContent = result.report.conference.name;
    els.engineStatus.textContent = result.report.status === 'insufficient_evidence' ? 'Partial report: the engine found limited verified evidence and did not pad recommendations.' : 'Live evidence-backed report complete.';
    els.engineBody.innerHTML = researchUi.renderEngineReport(result.report, talksById);
    els.engineBody.setAttribute('aria-busy', 'false');
    els.engineRetry.hidden = false;
    els.engineCancel.hidden = true;
  }

  function render() {
    populateCityFilter();
    const filtered = core.filterOpportunities(state.opportunities, currentFilters());
    filtered.sort((a, b) => {
      const ad = core.deadlineState(a.deadlineDate).days;
      const bd = core.deadlineState(b.deadlineDate).days;
      return (ad ?? 99999) - (bd ?? 99999) || a.name.localeCompare(b.name);
    });
    els.list.innerHTML = filtered.map(cardHtml).join('');
    els.empty.hidden = filtered.length !== 0;
    const activeCount = core.activeOpportunities(state.opportunities).length;
    els.count.textContent = `${filtered.length} of ${activeCount} open opportunities`;
    renderMetrics();
    renderTalks();
    renderResearch();
    renderSources();
  }

  function clearFilters() {
    els.search.value = '';
    els.statusFilter.value = 'all';
    els.sourceFilter.value = 'all';
    els.deadlineFilter.value = 'all';
    els.priorityFilter.value = 'all';
    els.travelFilter.value = 'all';
    els.cityFilter.value = 'all';
    els.hideOnlineFilter.checked = false;
    render();
  }

  function fillEditor(item) {
    $('recordId').value = item ? item.id : '';
    $('nameField').value = item?.name || '';
    $('categoryField').value = item?.category || '';
    $('locationField').value = item?.location || '';
    $('eventDateField').value = item?.eventDate || '';
    $('deadlineField').value = item?.deadlineDate || '';
    $('modeField').value = item?.deliveryMode || 'Hybrid';
    $('statusField').value = item?.status || 'Not started';
    $('priorityField').value = item?.priority || 'Medium';
    $('sourceTypeField').value = item?.sourceType || 'Official CFP';
    $('sourceField').value = item?.source || '';
    $('sourceUrlField').value = item?.sourceUrl || '';
    $('travelSupportField').value = item?.travelSupport || (item?.deliveryMode === 'Online' ? 'Online / no trip' : 'Not stated');
    $('travelDetailsField').value = item?.travelDetails || '';
    $('topicsField').value = (item?.topics || []).join(', ');
    $('nextActionField').value = item?.nextAction || '';
    $('notesField').value = item?.notes || '';
  }

  function openEditor(id) {
    activeEditId = id || null;
    const item = id ? state.opportunities.find(x => x.id === id) : null;
    $('editorTitle').textContent = item ? 'Edit opportunity' : 'Add opportunity';
    $('deleteButton').hidden = !item;
    fillEditor(item);
    els.dialog.showModal();
    $('nameField').focus();
  }

  function closeEditor() {
    els.form.reset();
    activeEditId = null;
    els.dialog.close();
  }

  function formRecord() {
    const old = state.opportunities.find(x => x.id === activeEditId);
    const status = $('statusField').value;
    return {
      ...(old || {}),
      id: old?.id || core.createId($('nameField').value, state.opportunities),
      name: $('nameField').value.trim(), category: $('categoryField').value.trim(), location: $('locationField').value.trim(),
      eventDate: $('eventDateField').value, deadlineDate: $('deadlineField').value, deadlineTimezone: old?.deadlineTimezone || 'UTC',
      deliveryMode: $('modeField').value, status, priority: $('priorityField').value, sourceType: $('sourceTypeField').value,
      source: $('sourceField').value.trim(), sourceUrl: $('sourceUrlField').value.trim(), sourceStatus: old?.sourceStatus || '', sourceScore: old?.sourceScore ?? '',
      travelSupport: $('travelSupportField').value, travelDetails: $('travelDetailsField').value.trim(),
      topics: $('topicsField').value.split(',').map(x => x.trim()).filter(Boolean), audience: old?.audience || ['Developers'],
      matchedTalkIds: old?.matchedTalkIds || [], nextAction: $('nextActionField').value.trim(), notes: $('notesField').value,
      submittedAt: status === 'Submitted' ? (old?.submittedAt || new Date().toISOString().slice(0,10)) : (old?.submittedAt || ''),
      confirmationReference: old?.confirmationReference || '', lastUpdated: new Date().toISOString().slice(0,10)
    };
  }

  function saveOpportunity(event) {
    event.preventDefault();
    const deadlineInput = $('deadlineField');
    deadlineInput.setCustomValidity(core.deadlineState(deadlineInput.value).key === 'passed' ? 'Only CFPs with an unexpired deadline can be tracked.' : '');
    if (!els.form.reportValidity()) return;
    const record = formRecord();
    const index = state.opportunities.findIndex(x => x.id === activeEditId);
    if (index >= 0) state.opportunities[index] = record;
    else state.opportunities.push(record);
    persist(index >= 0 ? 'Opportunity updated' : 'Opportunity added');
    closeEditor();
    render();
  }

  function deleteOpportunity() {
    if (!activeEditId) return;
    const item = state.opportunities.find(x => x.id === activeEditId);
    if (!window.confirm(`Delete “${item.name}”?`)) return;
    if (core.SEED_OPPORTUNITIES.some(seed => seed.id === activeEditId)) {
      state.dismissedIds = [...new Set([...(state.dismissedIds || []), activeEditId])];
    }
    state.opportunities = state.opportunities.filter(x => x.id !== activeEditId);
    persist('Opportunity deleted');
    closeEditor();
    render();
  }

  function download(name, type, content) {
    const url = URL.createObjectURL(new Blob([content], {type}));
    const a = document.createElement('a');
    a.href = url; a.download = name; document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 0);
  }

  function downloadJson() {
    const activeState = {...state, opportunities: core.activeOpportunities(state.opportunities)};
    download('speaker-application-tracker.json', 'application/json;charset=utf-8', JSON.stringify(activeState, null, 2));
    showToast('JSON backup exported');
  }

  function downloadCsv() {
    download('speaker-opportunities.csv', 'text/csv;charset=utf-8', '\ufeff' + core.toCsv(core.activeOpportunities(state.opportunities)));
    showToast('CSV exported');
  }

  function resetData() {
    if (!window.confirm('Replace all saved data with the current open CFPs and starter talk ideas?')) return;
    closeEngine();
    state = core.initialState();
    persist('Seed data restored');
    clearFilters();
  }

  async function importJson(file) {
    if (!file) return;
    try {
      const parsed = JSON.parse(await file.text());
      if (!parsed || parsed.version !== 5 || !Array.isArray(parsed.opportunities) || !Array.isArray(parsed.talks)) throw new Error('Unsupported file');
      closeEngine();
      state = {...parsed, opportunities: core.activeOpportunities(parsed.opportunities)}; persist('Backup imported'); clearFilters();
    } catch (error) {
      window.alert(`Could not import this file: ${error.message}`);
    } finally { $('importJson').value = ''; }
  }

  core.STATUSES.forEach(status => {
    els.statusFilter.insertAdjacentHTML('beforeend', `<option>${escapeHtml(status)}</option>`);
    $('statusField').insertAdjacentHTML('beforeend', `<option>${escapeHtml(status)}</option>`);
  });

  $('deadlineField').min = new Date().toISOString().slice(0, 10);
  $('deadlineField').addEventListener('input', event => event.target.setCustomValidity(''));
  $('addButton').addEventListener('click', () => openEditor());
  $('closeEditor').addEventListener('click', closeEditor);
  $('cancelEditor').addEventListener('click', closeEditor);
  $('deleteButton').addEventListener('click', deleteOpportunity);
  els.form.addEventListener('submit', saveOpportunity);
  ['input','change'].forEach(event => $('filters').addEventListener(event, render));
  $('clearFilters').addEventListener('click', clearFilters);
  $('emptyClear').addEventListener('click', clearFilters);
  $('exportJson').addEventListener('click', downloadJson);
  $('exportCsv').addEventListener('click', downloadCsv);
  $('resetData').addEventListener('click', resetData);
  $('importJson').addEventListener('change', event => importJson(event.target.files[0]));
  els.researchSearch.addEventListener('input', renderResearch);
  $('engineClose').addEventListener('click', closeEngine);
  els.engineCancel.addEventListener('click', closeEngine);
  els.engineRetry.addEventListener('click', () => { if (engineRun.opportunityId) runEngine(engineRun.opportunityId); });
  els.list.addEventListener('click', event => {
    const engineButton = event.target.closest('[data-engine-id]');
    if (engineButton) { runEngine(engineButton.dataset.engineId); return; }
    const researchButton = event.target.closest('[data-research-id]');
    if (researchButton) { openResearch(researchButton.dataset.researchId); return; }
    const editButton = event.target.closest('[data-edit-id]');
    if (editButton) openEditor(editButton.dataset.editId);
  });
  els.list.addEventListener('change', event => {
    const select = event.target.closest('[data-status-id]');
    if (!select) return;
    const item = state.opportunities.find(x => x.id === select.dataset.statusId);
    if (item) { item.status = select.value; item.lastUpdated = new Date().toISOString().slice(0,10); persist('Status updated'); render(); }
  });
  els.sourcesList.addEventListener('click', event => {
    const checkButton = event.target.closest('[data-check-source-id]');
    if (checkButton) markSourceChecked(checkButton.dataset.checkSourceId);
  });
  document.querySelectorAll('.view-tab').forEach(button => button.addEventListener('click', () => activateView(button.dataset.view)));
  document.querySelector('.view-tabs').addEventListener('keydown', event => {
    if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) return;
    const tabs = [...document.querySelectorAll('.view-tab')];
    const current = tabs.indexOf(document.activeElement);
    if (current < 0) return;
    event.preventDefault();
    const index = event.key === 'Home' ? 0 : event.key === 'End' ? tabs.length - 1 : (current + (event.key === 'ArrowRight' ? 1 : -1) + tabs.length) % tabs.length;
    activateView(tabs[index].dataset.view);
    tabs[index].focus();
  });
  els.dialog.addEventListener('click', event => { if (event.target === els.dialog) closeEditor(); });
  activateView('pipeline');
  render();
})();
