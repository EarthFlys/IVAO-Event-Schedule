/* ═══════════════════════════════════════════════════════════════
   planner.js — Work Planning System (Zone-based: TH / IN / ID / XE)
   ═══════════════════════════════════════════════════════════════ */

const Planner = (() => {

    const ZONES = [
        {
            key: 'TH', label: 'Thailand', flag: '🇹🇭', badge: 'thailand',
            color: 'var(--zone-th-color)',
            airports: ['VTBD', 'VTBS', 'VTCC', 'VTSP']
        },
        {
            key: 'IN', label: 'India', flag: '🇮🇳', badge: 'india',
            color: 'var(--zone-in-color)',
            airports: ['VIDP', 'VABB', 'VOBL', 'VOMM']
        },
        {
            key: 'ID', label: 'Indonesia', flag: '🇮🇩', badge: 'indonesia',
            color: 'var(--zone-id-color)',
            airports: ['WIII', 'WADD', 'WRAP', 'WARR']
        },
        {
            key: 'XE', label: 'Indo XE', flag: '🌏', badge: 'xe',
            color: 'var(--zone-xe-color)',
            airports: ['WBKK', 'WSSS', 'VVTS', 'RPLL']
        }
    ];

    let currentZone = 'TH';
    let tasks = [];
    let syncInterval = null;
    let isSyncing = false;
    let lastSyncTime = null;

    // ── API helpers ────────────────────────────────────────────
    async function fetchTasks() {
        try {
            const res = await fetch('/api/workplan');
            if (!res.ok) throw new Error('Failed');
            return await res.json();
        } catch (e) {
            console.warn('Planner: fetch failed, using cached data', e);
            return tasks;
        }
    }

    async function createTask(data) {
        const token = IVAOAuth.getToken();
        const res = await fetch('/api/workplan', {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                ...(token ? { Authorization: `Bearer ${token}` } : {})
            },
            body: JSON.stringify(data)
        });
        if (!res.ok) { const err = await res.json(); throw new Error(err.error || 'Failed to create task'); }
        return res.json();
    }

    async function updateTask(id, data) {
        const token = IVAOAuth.getToken();
        const res = await fetch(`/api/workplan/${id}`, {
            method: 'PUT',
            headers: {
                'Content-Type': 'application/json',
                ...(token ? { Authorization: `Bearer ${token}` } : {})
            },
            body: JSON.stringify(data)
        });
        if (!res.ok) { const err = await res.json(); throw new Error(err.error || 'Failed to update'); }
        return res.json();
    }

    async function deleteTask(id) {
        const token = IVAOAuth.getToken();
        const res = await fetch(`/api/workplan/${id}`, {
            method: 'DELETE',
            headers: token ? { Authorization: `Bearer ${token}` } : {}
        });
        if (!res.ok) { const err = await res.json(); throw new Error(err.error || 'Failed to delete'); }
        return res.json();
    }

    // ── Sync ──────────────────────────────────────────────────
    async function sync(showLoader = false) {
        if (isSyncing) return;
        isSyncing = true;
        updateSyncUI(true);
        try {
            tasks = await fetchTasks();
            lastSyncTime = new Date();
            renderAllZoneCounts();
            renderCurrentZone();
            updateSyncUI(false);
        } catch (e) {
            updateSyncUI(false);
        }
        isSyncing = false;
    }

    function updateSyncUI(syncing) {
        const dot = document.getElementById('planner-sync-dot');
        const time = document.getElementById('planner-sync-time');
        const btn = document.getElementById('planner-sync-btn');
        if (dot) dot.className = 'sync-dot' + (syncing ? ' syncing' : '');
        if (time) time.textContent = syncing ? 'Syncing...' : (lastSyncTime ? 'Last sync ' + formatSyncTime(lastSyncTime) : '--');
        if (btn) btn.className = 'sync-btn' + (syncing ? ' spinning' : '');
    }

    function formatSyncTime(d) {
        return d.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit', second: '2-digit' });
    }

    function renderAllZoneCounts() {
        ZONES.forEach(z => {
            const zoneTasks = tasks.filter(t => t.zone === z.key);
            const countEl = document.getElementById(`zone-count-${z.key}`);
            if (countEl) countEl.textContent = zoneTasks.length;
        });
    }

    // ── Render Main Page ──────────────────────────────────────
    function render(container) {
        container.innerHTML = buildPageHtml();
        if (window.lucide) lucide.createIcons();

        document.querySelectorAll('.zone-tab').forEach(tab => {
            tab.addEventListener('click', () => {
                currentZone = tab.dataset.zone;
                document.querySelectorAll('.zone-tab').forEach(t => t.classList.toggle('active', t.dataset.zone === currentZone));
                document.querySelectorAll('.zone-panel').forEach(p => p.classList.toggle('active', p.id === `zone-panel-${currentZone}`));
                renderCurrentZone();
                if (window.lucide) lucide.createIcons();
            });
        });

        sync();

        if (syncInterval) clearInterval(syncInterval);
        syncInterval = setInterval(() => sync(), 30_000);
    }

    function buildPageHtml() {
        const tabsHtml = ZONES.map(z => `
            <button class="zone-tab ${z.key === currentZone ? 'active' : ''}" data-zone="${z.key}">
                <span class="zone-tab-flag">${z.flag}</span>
                ${z.label}
                <span class="zone-tab-count" id="zone-count-${z.key}">0</span>
            </button>
        `).join('');

        const panelsHtml = ZONES.map(z => `
            <div class="zone-panel ${z.key === currentZone ? 'active' : ''}" id="zone-panel-${z.key}">
                <div id="zone-content-${z.key}">
                    ${buildSkeletonTasks()}
                </div>
            </div>
        `).join('');

        return `
            <div class="planner-hero">
                <div class="container">
                    <div class="page-hero-title">Work Planning</div>
                    <p class="page-hero-sub" style="margin-bottom:20px;">Zone-based task management for IVAO Event Staff</p>

                    <div class="sync-bar">
                        <div class="sync-badge">
                            <span class="sync-dot" id="planner-sync-dot"></span>
                            <span id="planner-sync-time">Loading...</span>
                        </div>
                        <button class="sync-btn" id="planner-sync-btn" onclick="Planner.manualSync()">
                            <i data-lucide="refresh-cw"></i> Sync Now
                        </button>
                    </div>

                    <div class="zone-tabs">
                        ${tabsHtml}
                    </div>
                </div>
            </div>

            <div class="container page-wrapper">
                ${panelsHtml}
            </div>
        `;
    }

    function buildSkeletonTasks() {
        return `<div class="task-grid">
            ${[1,2,3].map(() => `
                <div class="task-card">
                    <div class="skeleton" style="height:16px;width:70%;border-radius:4px;"></div>
                    <div class="skeleton" style="height:12px;width:40%;border-radius:4px;margin-top:8px;"></div>
                    <div class="skeleton" style="height:40px;border-radius:8px;margin-top:12px;"></div>
                    <div class="skeleton" style="height:32px;border-radius:6px;margin-top:8px;"></div>
                </div>
            `).join('')}
        </div>`;
    }

    function renderCurrentZone() {
        renderAllZoneCounts();

        const zone = ZONES.find(z => z.key === currentZone);
        if (!zone) return;

        const panel = document.getElementById(`zone-content-${currentZone}`);
        if (!panel) return;

        const zoneTasks = tasks.filter(t => t.zone === currentZone);
        panel.innerHTML = buildZoneContent(zone, zoneTasks);
        if (window.lucide) lucide.createIcons();
    }

    function buildZoneContent(zone, zoneTasks) {
        const planned = zoneTasks.filter(t => t.status === 'planned').length;
        const inProgress = zoneTasks.filter(t => t.status === 'in-progress').length;
        const done = zoneTasks.filter(t => t.status === 'done').length;
        const isStaff = IVAOAuth.isStaff();

        const statsHtml = `
            <div class="zone-stats-row">
                <div class="zone-stat">
                    <div class="zone-stat-icon total"><i data-lucide="clipboard-list"></i></div>
                    <div><div class="zone-stat-value">${zoneTasks.length}</div><div class="zone-stat-label">Total Tasks</div></div>
                </div>
                <div class="zone-stat">
                    <div class="zone-stat-icon planned"><i data-lucide="clock"></i></div>
                    <div><div class="zone-stat-value">${planned}</div><div class="zone-stat-label">Planned</div></div>
                </div>
                <div class="zone-stat">
                    <div class="zone-stat-icon progress"><i data-lucide="loader"></i></div>
                    <div><div class="zone-stat-value">${inProgress}</div><div class="zone-stat-label">In Progress</div></div>
                </div>
                <div class="zone-stat">
                    <div class="zone-stat-icon done"><i data-lucide="check-circle-2"></i></div>
                    <div><div class="zone-stat-value">${done}</div><div class="zone-stat-label">Done</div></div>
                </div>
            </div>
        `;

        const headerHtml = `
            <div class="zone-header">
                <div class="zone-title-group">
                    <span class="zone-flag-big">${zone.flag}</span>
                    <div>
                        <div class="zone-title">${zone.label} Zone</div>
                        <div class="zone-subtitle">${zone.airports.join(' · ')}</div>
                    </div>
                </div>
                <span class="zone-badge ${zone.badge}">${zone.key} Zone</span>
                ${isStaff ? `<button class="btn btn-primary" onclick="Planner.openAddTask('${zone.key}')">
                    <i data-lucide="plus"></i> Add Task
                </button>` : ''}
            </div>
        `;

        let taskCards = '';
        if (zoneTasks.length === 0) {
            taskCards = `<div class="zone-empty">
                <i data-lucide="clipboard-x"></i>
                <div class="zone-empty-title">No tasks yet</div>
                <div class="zone-empty-desc">${isStaff ? 'Click "Add Task" to create the first task for this zone.' : 'No tasks have been assigned to this zone yet.'}</div>
            </div>`;
        } else {
            taskCards = zoneTasks.map((task, i) => buildTaskCard(task, zone, i)).join('');
        }

        const addCardHtml = isStaff ? `
            <div class="task-add-card" onclick="Planner.openAddTask('${zone.key}')">
                <i data-lucide="plus-circle"></i>
                <span class="task-add-label">Add New Task</span>
            </div>
        ` : '';

        return `
            ${headerHtml}
            ${statsHtml}
            <div class="task-grid">
                ${taskCards}
                ${addCardHtml}
            </div>
        `;
    }

    function buildTaskCard(task, zone, index = 0) {
        const statusLabel = { planned: 'Planned', 'in-progress': 'In Progress', done: 'Done' }[task.status] || task.status;
        const isStaff = IVAOAuth.isStaff();
        const initials = (task.assignee || '??').split(' ').map(w => w[0]).join('').slice(0, 2).toUpperCase();

        const timeHtml = (task.dateStart || task.dateEnd) ? `
            <div class="task-time">
                <i data-lucide="clock"></i>
                ${task.dateStart ? formatTaskTime(task.dateStart) : '?'} — ${task.dateEnd ? formatTaskTime(task.dateEnd) : '?'} UTC
            </div>
        ` : '';

        const notesHtml = task.notes ? `<div class="task-notes">${escapeHtml(task.notes)}</div>` : '';

        const actionsHtml = isStaff ? `
            <div class="task-actions">
                <button class="btn btn-sm btn-secondary" onclick="Planner.openEditTask('${task.id}')" title="Edit Task">
                    <i data-lucide="pencil"></i> Edit
                </button>
                ${task.status !== 'done' ? `<button class="btn btn-sm btn-success" onclick="Planner.markDone('${task.id}')" title="Mark as Done">
                    <i data-lucide="check"></i> Done
                </button>` : ''}
                <button class="btn btn-sm btn-danger" onclick="Planner.confirmDelete('${task.id}')" title="Delete Task" style="margin-left:auto;">
                    <i data-lucide="trash-2"></i>
                </button>
            </div>
        ` : '';

        return `
            <div class="task-card ${zone.badge}" data-task-id="${task.id}" style="animation-delay:${index * 0.05}s">
                <div class="task-header">
                    <div class="task-title">${escapeHtml(task.title)}</div>
                    <span class="task-status ${task.status}">${statusLabel}</span>
                </div>
                <div class="task-meta">
                    ${task.airport ? `<span class="task-tag airport"><i data-lucide="plane-takeoff"></i>${escapeHtml(task.airport)}</span>` : ''}
                    ${task.sector ? `<span class="task-tag sector"><i data-lucide="layers"></i>${escapeHtml(task.sector)}</span>` : ''}
                </div>
                <div class="task-assignee">
                    <div class="task-avatar">${initials}</div>
                    <div>
                        <div class="task-avatar-name">${escapeHtml(task.assignee || 'Unassigned')}</div>
                        <div class="task-avatar-role">${zone.label} Zone Staff</div>
                    </div>
                </div>
                ${timeHtml}
                ${notesHtml}
                ${actionsHtml}
            </div>
        `;
    }

    function formatTaskTime(isoStr) {
        if (!isoStr) return '--';
        const d = new Date(isoStr);
        return d.toLocaleString('en-GB', {
            day: '2-digit', month: 'short',
            hour: '2-digit', minute: '2-digit',
            timeZone: 'UTC'
        }) + 'z';
    }

    // ── Modal: Add/Edit Task ──────────────────────────────────
    function openAddTask(zone) {
        const z = ZONES.find(zz => zz.key === zone) || ZONES[0];
        openModal(buildTaskModal(null, z));
        if (window.lucide) lucide.createIcons();
    }

    function openEditTask(taskId) {
        const task = tasks.find(t => t.id === taskId);
        if (!task) { showToast('Task not found', 'error'); return; }
        const z = ZONES.find(zz => zz.key === task.zone) || ZONES[0];
        openModal(buildTaskModal(task, z));
        if (window.lucide) lucide.createIcons();
    }

    function buildTaskModal(task, zone) {
        const isEdit = !!task;
        const allZones = ZONES.map(z => `<option value="${z.key}" ${(task?.zone || zone.key) === z.key ? 'selected' : ''}>${z.flag} ${z.label}</option>`).join('');
        const statusOpts = [
            { v: 'planned', l: 'Planned' },
            { v: 'in-progress', l: 'In Progress' },
            { v: 'done', l: 'Done' }
        ].map(s => `<option value="${s.v}" ${(task?.status || 'planned') === s.v ? 'selected' : ''}>${s.l}</option>`).join('');

        const toLocalInput = (iso) => {
            if (!iso) return '';
            const d = new Date(iso);
            const pad = n => String(n).padStart(2, '0');
            return `${d.getUTCFullYear()}-${pad(d.getUTCMonth()+1)}-${pad(d.getUTCDate())}T${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())}`;
        };

        return `
            <div class="modal-header">
                <h3 class="modal-title">${isEdit ? '✏️ Edit Task' : '➕ Add New Task'}</h3>
                <button class="modal-close" onclick="closeModal(event)"><i data-lucide="x"></i></button>
            </div>
            <div class="modal-body">
                <div class="planner-form" id="task-modal-form">
                    <div class="form-group">
                        <label class="form-label">Title <span class="required">*</span></label>
                        <input type="text" class="form-input" id="task-title" placeholder="e.g. Monitor VTBD approach sector" value="${escapeHtml(task?.title || '')}" required>
                    </div>
                    <div style="display:grid;grid-template-columns:1fr 1fr;gap:12px;">
                        <div class="form-group">
                            <label class="form-label">Zone <span class="required">*</span></label>
                            <select class="form-input" id="task-zone">${allZones}</select>
                        </div>
                        <div class="form-group">
                            <label class="form-label">Status</label>
                            <select class="form-input" id="task-status">${statusOpts}</select>
                        </div>
                    </div>
                    <div class="form-group">
                        <label class="form-label">Assignee <span class="required">*</span></label>
                        <input type="text" class="form-input" id="task-assignee" placeholder="Full name of responsible person" value="${escapeHtml(task?.assignee || '')}">
                    </div>
                    <div style="display:grid;grid-template-columns:1fr 1fr;gap:12px;">
                        <div class="form-group">
                            <label class="form-label">Airport (ICAO)</label>
                            <input type="text" class="form-input font-mono" id="task-airport" placeholder="e.g. VTBD" maxlength="4" style="text-transform:uppercase" value="${escapeHtml(task?.airport || '')}">
                        </div>
                        <div class="form-group">
                            <label class="form-label">Sector / Position</label>
                            <input type="text" class="form-input" id="task-sector" placeholder="e.g. Approach, TWR" value="${escapeHtml(task?.sector || '')}">
                        </div>
                    </div>
                    <div style="display:grid;grid-template-columns:1fr 1fr;gap:12px;">
                        <div class="form-group">
                            <label class="form-label">Start (UTC)</label>
                            <input type="datetime-local" class="form-input" id="task-date-start" value="${toLocalInput(task?.dateStart)}">
                        </div>
                        <div class="form-group">
                            <label class="form-label">End (UTC)</label>
                            <input type="datetime-local" class="form-input" id="task-date-end" value="${toLocalInput(task?.dateEnd)}">
                        </div>
                    </div>
                    <div class="form-group">
                        <label class="form-label">Notes</label>
                        <textarea class="form-input" id="task-notes" placeholder="Additional notes or coordination info..." style="min-height:80px;">${escapeHtml(task?.notes || '')}</textarea>
                    </div>
                </div>
            </div>
            <div class="modal-footer">
                <button class="btn btn-ghost" onclick="closeModal(event)">Cancel</button>
                <button class="btn btn-primary" onclick="Planner.submitTask('${isEdit ? task.id : ''}')">
                    <i data-lucide="${isEdit ? 'save' : 'plus-circle'}"></i>
                    ${isEdit ? 'Save Changes' : 'Create Task'}
                </button>
            </div>
        `;
    }

    async function submitTask(editId) {
        const title = document.getElementById('task-title')?.value?.trim();
        const zone = document.getElementById('task-zone')?.value;
        const status = document.getElementById('task-status')?.value;
        const assignee = document.getElementById('task-assignee')?.value?.trim();
        const airport = (document.getElementById('task-airport')?.value?.trim() || '').toUpperCase();
        const sector = document.getElementById('task-sector')?.value?.trim();
        const dateStartRaw = document.getElementById('task-date-start')?.value;
        const dateEndRaw = document.getElementById('task-date-end')?.value;
        const notes = document.getElementById('task-notes')?.value?.trim();

        if (!title) { showToast('Title is required', 'warning'); return; }
        if (!assignee) { showToast('Assignee is required', 'warning'); return; }

        const data = {
            zone, title, assignee, airport, sector, status, notes,
            dateStart: dateStartRaw ? new Date(dateStartRaw + 'Z').toISOString() : null,
            dateEnd: dateEndRaw ? new Date(dateEndRaw + 'Z').toISOString() : null
        };

        const submitBtn = document.querySelector('.modal-footer .btn-primary');
        if (submitBtn) { submitBtn.disabled = true; submitBtn.textContent = 'Saving...'; }

        try {
            if (editId) {
                await updateTask(editId, data);
                showToast('Task updated successfully!', 'success');
            } else {
                await createTask(data);
                showToast('Task created successfully!', 'success');
            }
            const overlay = document.getElementById('modal-overlay');
            if (overlay) { overlay.classList.remove('active'); document.body.style.overflow = ''; }
            await sync();
        } catch (e) {
            showToast('Error: ' + e.message, 'error');
            if (submitBtn) { submitBtn.disabled = false; submitBtn.textContent = editId ? 'Save Changes' : 'Create Task'; }
        }
    }

    async function markDone(taskId) {
        try {
            await updateTask(taskId, { status: 'done' });
            showToast('Task marked as done ✓', 'success');
            await sync();
        } catch (e) {
            showToast('Error: ' + e.message, 'error');
        }
    }

    function confirmDelete(taskId) {
        const task = tasks.find(t => t.id === taskId);
        openModal(`
            <div class="modal-header">
                <h3 class="modal-title">Delete Task</h3>
                <button class="modal-close" onclick="closeModal(event)"><i data-lucide="x"></i></button>
            </div>
            <div class="modal-body">
                <p style="color:var(--text-secondary);font-size:.9rem;line-height:1.6;">
                    Are you sure you want to delete "<strong style="color:var(--text-primary);">${escapeHtml(task?.title || 'this task')}</strong>"?
                    <br><span style="color:var(--red);font-size:.82rem;">This action cannot be undone.</span>
                </p>
            </div>
            <div class="modal-footer">
                <button class="btn btn-ghost" onclick="closeModal(event)">Cancel</button>
                <button class="btn btn-danger" onclick="Planner.doDelete('${taskId}')">
                    <i data-lucide="trash-2"></i> Delete
                </button>
            </div>
        `);
        if (window.lucide) lucide.createIcons();
    }

    async function doDelete(taskId) {
        try {
            await deleteTask(taskId);
            const overlay = document.getElementById('modal-overlay');
            if (overlay) { overlay.classList.remove('active'); document.body.style.overflow = ''; }
            showToast('Task deleted', 'success');
            await sync();
        } catch (e) {
            showToast('Error: ' + e.message, 'error');
        }
    }

    function manualSync() { sync(); }

    function destroy() {
        if (syncInterval) { clearInterval(syncInterval); syncInterval = null; }
    }

    return {
        render,
        manualSync,
        openAddTask,
        openEditTask,
        submitTask,
        markDone,
        confirmDelete,
        doDelete,
        destroy
    };
})();

window.Planner = Planner;
console.log('✅ planner.js loaded — Zones: TH, IN, ID, XE');
