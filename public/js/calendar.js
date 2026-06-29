/* ═══════════════════════════════════════════════════════════════
   calendar.js — Calendar View Renderer (Dark Theme)
   ═══════════════════════════════════════════════════════════════ */

const CalendarView = (() => {
    let currentYear;
    let currentMonth;
    let events = [];

    const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
    const MONTHS = [
        'January', 'February', 'March', 'April', 'May', 'June',
        'July', 'August', 'September', 'October', 'November', 'December'
    ];

    function init() {
        const now = new Date();
        currentYear = now.getFullYear();
        currentMonth = now.getMonth();
    }

    // ── Render Calendar Page ───────────────────────────────────
    function render(app) {
        init();

        app.innerHTML = `
            <section class="page-hero">
                <div class="container">
                    <h1 class="page-hero-title">Event Calendar</h1>
                    <p class="page-hero-sub">View all scheduled events across TH · IN · ID · XE divisions at a glance</p>
                </div>
            </section>

            <div class="container page-wrapper">
                <div class="calendar-wrapper">
                    <div class="calendar-nav">
                        <button class="cal-nav-btn" onclick="CalendarView.prevMonth()" title="Previous month">
                            <i data-lucide="chevron-left"></i>
                        </button>
                        <span class="calendar-nav-title" id="calendar-month-title">${MONTHS[currentMonth]} ${currentYear}</span>
                        <div style="display:flex;gap:6px;align-items:center;">
                            <button class="cal-nav-btn" onclick="CalendarView.today()" title="Go to today"
                                style="width:auto;padding:0 14px;font-size:.78rem;font-weight:600;">
                                Today
                            </button>
                            <button class="cal-nav-btn" onclick="CalendarView.nextMonth()" title="Next month">
                                <i data-lucide="chevron-right"></i>
                            </button>
                        </div>
                    </div>
                    <div class="calendar-grid" id="calendar-grid">
                        ${DAYS.map(d => `<div class="calendar-day-header">${d}</div>`).join('')}
                        <div style="padding:40px;text-align:center;grid-column:1/-1;color:var(--text-muted);">
                            <div class="loading-spinner" style="margin:0 auto 12px;"></div>
                            Loading events...
                        </div>
                    </div>
                    <div id="calendar-legend" style="display:flex;gap:14px;padding:14px 20px;border-top:1px solid var(--border);flex-wrap:wrap;">
                        <span style="display:flex;align-items:center;gap:6px;font-size:.75rem;color:var(--text-muted);">
                            <span style="width:10px;height:10px;border-radius:2px;background:rgba(59,130,246,.2);display:inline-block;border:1px solid rgba(59,130,246,.4);"></span>Upcoming
                        </span>
                        <span style="display:flex;align-items:center;gap:6px;font-size:.75rem;color:var(--text-muted);">
                            <span style="width:10px;height:10px;border-radius:2px;background:rgba(52,211,153,.2);display:inline-block;border:1px solid rgba(52,211,153,.4);"></span>Live
                        </span>
                        <span style="display:flex;align-items:center;gap:6px;font-size:.75rem;color:var(--text-muted);">
                            <span style="width:10px;height:10px;border-radius:2px;background:rgba(148,184,216,.08);display:inline-block;border:1px solid rgba(148,184,216,.2);"></span>Completed
                        </span>
                    </div>
                </div>

                <!-- Upcoming Events Quick List -->
                <div id="calendar-upcoming" style="margin-top:24px;"></div>
            </div>
        `;

        if (window.lucide) lucide.createIcons();

        setTimeout(async () => {
            try {
                events = await EventsAPI.getAll();
            } catch (err) {
                events = [];
            }
            if (window.location.hash === '#/calendar') {
                refreshGrid();
                renderUpcomingList();
            }
        }, 0);
    }

    // ── Build Calendar Grid ────────────────────────────────────
    function buildGrid() {
        let html = DAYS.map(d => `<div class="calendar-day-header">${d}</div>`).join('');

        const firstDay = new Date(currentYear, currentMonth, 1).getDay();
        const daysInMonth = new Date(currentYear, currentMonth + 1, 0).getDate();
        const prevDays = new Date(currentYear, currentMonth, 0).getDate();

        const today = new Date();
        const isCurrentMonth = today.getFullYear() === currentYear && today.getMonth() === currentMonth;
        const todayDate = today.getDate();

        // Previous month filler
        for (let i = firstDay - 1; i >= 0; i--) {
            const day = prevDays - i;
            html += `<div class="calendar-cell other-month">
                <div class="cal-date">${day}</div>
            </div>`;
        }

        // Current month days
        for (let d = 1; d <= daysInMonth; d++) {
            const isToday = isCurrentMonth && d === todayDate;
            const dayEvents = getEventsForDay(d);
            const hasEvents = dayEvents.length > 0;

            html += `<div class="calendar-cell${isToday ? ' today' : ''}${hasEvents ? ' has-events' : ''}" data-day="${d}">
                <div class="cal-date${isToday ? ' today-date' : ''}">${d}</div>
                <div>
                    ${dayEvents.slice(0, 3).map(ev => {
                        const status = getEventStatus(ev);
                        return `<span class="cal-event-dot ${status === 'live' ? 'live' : ''}"
                            onclick="event.stopPropagation(); navigateTo('/event/${ev.id}')"
                            title="${escapeHtml(ev.title)}">
                            ${escapeHtml(ev.title)}
                        </span>`;
                    }).join('')}
                    ${dayEvents.length > 3 ? `<span style="font-size:.6rem;color:var(--text-muted);display:block;margin-top:2px;">+${dayEvents.length - 3} more</span>` : ''}
                </div>
            </div>`;
        }

        // Next month filler
        const totalCells = firstDay + daysInMonth;
        const remaining = totalCells % 7 === 0 ? 0 : 7 - (totalCells % 7);
        for (let i = 1; i <= remaining; i++) {
            html += `<div class="calendar-cell other-month">
                <div class="cal-date">${i}</div>
            </div>`;
        }

        return html;
    }

    // ── Get Events for a Day ───────────────────────────────────
    function getEventsForDay(day) {
        return events.filter(ev => {
            const start = new Date(ev.dateStart);
            const end = new Date(ev.dateEnd);
            const dayStart = new Date(currentYear, currentMonth, day, 0, 0, 0);
            const dayEnd = new Date(currentYear, currentMonth, day, 23, 59, 59);
            return start <= dayEnd && end >= dayStart;
        });
    }

    // ── Render Upcoming List ────────────────────────────────────
    function renderUpcomingList() {
        const container = document.getElementById('calendar-upcoming');
        if (!container) return;

        const now = new Date();
        const upcoming = events
            .filter(ev => new Date(ev.dateStart) > now)
            .sort((a, b) => new Date(a.dateStart) - new Date(b.dateStart))
            .slice(0, 5);

        if (upcoming.length === 0) return;

        container.innerHTML = `
            <div class="detail-card">
                <div class="detail-card-title"><i data-lucide="clock"></i> Upcoming Events</div>
                <div style="display:flex;flex-direction:column;gap:10px;">
                    ${upcoming.map(ev => `
                        <div style="display:flex;align-items:center;gap:14px;padding:12px;background:var(--surface-raised);border-radius:var(--radius-sm);cursor:pointer;transition:var(--transition);"
                            onclick="navigateTo('/event/${ev.id}')"
                            onmouseover="this.style.background='var(--surface-hover)'"
                            onmouseout="this.style.background='var(--surface-raised)'">
                            <div style="width:42px;height:42px;border-radius:var(--radius-sm);background:var(--blue-bg);border:1px solid var(--border-blue);display:flex;flex-direction:column;align-items:center;justify-content:center;flex-shrink:0;">
                                <span style="font-size:.65rem;color:var(--text-muted);text-transform:uppercase;letter-spacing:.05em;">${MONTHS[new Date(ev.dateStart).getMonth()].slice(0,3)}</span>
                                <span style="font-size:1rem;font-weight:800;color:var(--ivao-blue-light);line-height:1;">${new Date(ev.dateStart).getDate()}</span>
                            </div>
                            <div style="flex:1;min-width:0;">
                                <div style="font-size:.88rem;font-weight:600;color:var(--text-primary);white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">${escapeHtml(ev.title)}</div>
                                <div style="font-size:.75rem;color:var(--text-muted);margin-top:2px;">${formatDateTime(ev.dateStart)} UTC · ${escapeHtml(ev.departureIcao)} → ${escapeHtml(ev.arrivalIcao)}</div>
                            </div>
                            <span class="status-pill upcoming"><span class="dot"></span>in ${timeUntil(ev.dateStart)}</span>
                        </div>
                    `).join('')}
                </div>
            </div>
        `;

        if (window.lucide) lucide.createIcons();
    }

    // ── Navigation ─────────────────────────────────────────────
    function prevMonth() {
        currentMonth--;
        if (currentMonth < 0) { currentMonth = 11; currentYear--; }
        refreshGrid();
    }

    function nextMonth() {
        currentMonth++;
        if (currentMonth > 11) { currentMonth = 0; currentYear++; }
        refreshGrid();
    }

    function today() {
        const now = new Date();
        currentYear = now.getFullYear();
        currentMonth = now.getMonth();
        refreshGrid();
    }

    function refreshGrid() {
        const grid = document.getElementById('calendar-grid');
        const title = document.getElementById('calendar-month-title');
        if (grid) grid.innerHTML = buildGrid();
        if (title) title.textContent = `${MONTHS[currentMonth]} ${currentYear}`;
        if (window.lucide) lucide.createIcons();
    }

    return { render, prevMonth, nextMonth, today };
})();

window.CalendarView = CalendarView;
console.log('✅ calendar.js loaded');
