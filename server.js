require('dotenv').config();
const express = require('express');
const cors = require('cors');
const path = require('path');
const { v4: uuidv4 } = require('uuid');
const { initializeApp, cert } = require('firebase-admin/app');
const { getFirestore } = require('firebase-admin/firestore');

// ─── Staff Configuration ──────────────────────────────────────
// Divisions whose staff members can manage events
const STAFF_DIVISIONS = ['TH', 'XE', 'IN', 'ID'];

const app = express();
const PORT = process.env.PORT || 3000;

// ─── Firebase Admin Init ───────────────────────────────────────
let db;

function getDB() {
    if (db) return db;

    const projectId = process.env.FIREBASE_PROJECT_ID;
    const clientEmail = process.env.FIREBASE_CLIENT_EMAIL;
    const privateKey = process.env.FIREBASE_PRIVATE_KEY?.replace(/\\n/g, '\n');

    if (!projectId || !clientEmail || !privateKey) {
        throw new Error('Missing Firebase environment variables (FIREBASE_PROJECT_ID, FIREBASE_CLIENT_EMAIL, FIREBASE_PRIVATE_KEY)');
    }

    initializeApp({
        credential: cert({ projectId, clientEmail, privateKey })
    });

    db = getFirestore();
    console.log('✅ Connected to Firebase Firestore');
    return db;
}

function eventsCol() {
    return getDB().collection('events');
}

function workplanCol() {
    return getDB().collection('workplan');
}

// ─── Middleware ────────────────────────────────────────────────
app.use(cors());
app.use(express.json({ limit: '10mb' }));

// No-cache for JS/CSS so Vercel CDN serves fresh files on each deploy
app.use((req, res, next) => {
    if (req.path.endsWith('.js') || req.path.endsWith('.css')) {
        res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');
        res.setHeader('Pragma', 'no-cache');
        res.setHeader('Expires', '0');
    }
    next();
});

app.use(express.static(path.join(__dirname, 'public')));
app.use('/image', express.static(path.join(__dirname, 'image')));

// ─── Auth Middleware ───────────────────────────────────────────
function requireAuth(req, res, next) {
    const token = req.headers.authorization;
    if (!token) return res.status(401).json({ error: 'Not authenticated' });
    next();
}

// ─── Staff Verification Middleware ─────────────────────────────
// Calls IVAO API to verify user's staff position in allowed divisions
async function requireStaff(req, res, next) {
    const token = req.headers.authorization;
    if (!token) return res.status(401).json({ error: 'Not authenticated' });

    try {
        const userRes = await fetch('https://api.ivao.aero/v2/users/me', {
            headers: { Authorization: token }
        });

        if (!userRes.ok) {
            return res.status(401).json({ error: 'Invalid or expired token' });
        }

        const data = await userRes.json();

        // Collect all staff positions
        const staffPositions = data.staffPositions || data.userStaffPositions || [];
        const singleStaff = data.staff || null;
        const allPositions = [...staffPositions];
        if (singleStaff && singleStaff.divisionId) {
            allPositions.push(singleStaff);
        }

        // Check if user holds a position in an allowed division
        const hasStaffRole = allPositions.some(pos => {
            const div = (pos.divisionId || pos.division || '').toUpperCase();
            return STAFF_DIVISIONS.includes(div);
        }) || data.isStaff === true;

        if (!hasStaffRole) {
            return res.status(403).json({
                error: 'Forbidden — Event Staff role required',
                detail: `Only staff members in divisions ${STAFF_DIVISIONS.join(', ')} can perform this action.`
            });
        }

        // Attach user info to request for downstream use
        req.ivaoUser = {
            vid: data.id,
            firstName: data.firstName,
            lastName: data.lastName,
            division: data.divisionId,
            isStaff: true
        };
        next();
    } catch (err) {
        console.error('Staff verification error:', err);
        return res.status(500).json({ error: 'Failed to verify staff role' });
    }
}

// ─── Health Check ──────────────────────────────────────────────
app.get('/api/health', (req, res) => {
    res.json({ status: 'ok', time: new Date().toISOString() });
});

// ─── OAuth Proxy ───────────────────────────────────────────────
app.post('/api/auth/token', async (req, res) => {
    const { code, code_verifier, redirect_uri } = req.body;
    const CLIENT_ID = process.env.IVAO_CLIENT_ID;
    const CLIENT_SECRET = process.env.IVAO_CLIENT_SECRET;

    if (!CLIENT_ID || !CLIENT_SECRET) {
        return res.status(500).json({ error: 'OAuth credentials not configured' });
    }

    try {
        const params = new URLSearchParams({
            grant_type: 'authorization_code',
            code,
            client_id: CLIENT_ID,
            client_secret: CLIENT_SECRET,
            redirect_uri,
            code_verifier
        });

        const response = await fetch('https://api.ivao.aero/v2/oauth/token', {
            method: 'POST',
            headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
            body: params.toString()
        });

        const data = await response.json();
        if (!response.ok) return res.status(response.status).json(data);
        res.json(data);
    } catch (err) {
        console.error('Token exchange error:', err);
        res.status(500).json({ error: 'Token exchange failed' });
    }
});

// ─── User Profile Proxy (for debugging / role check) ──────────
app.get('/api/auth/me', async (req, res) => {
    const token = req.headers.authorization;
    if (!token) return res.status(401).json({ error: 'Not authenticated' });

    try {
        const response = await fetch('https://api.ivao.aero/v2/users/me', {
            headers: { Authorization: token }
        });
        const data = await response.json();
        if (!response.ok) return res.status(response.status).json(data);

        // Determine staff status for the client
        const staffPositions = data.staffPositions || data.userStaffPositions || [];
        const singleStaff = data.staff || null;
        const allPositions = [...staffPositions];
        if (singleStaff && singleStaff.divisionId) allPositions.push(singleStaff);

        const staffInAllowedDiv = allPositions.find(pos => {
            const div = (pos.divisionId || pos.division || '').toUpperCase();
            return STAFF_DIVISIONS.includes(div);
        });

        res.json({
            vid: data.id,
            firstName: data.firstName,
            lastName: data.lastName,
            divisionId: data.divisionId,
            isStaff: !!staffInAllowedDiv || data.isStaff === true,
            staffPositions: allPositions,
            matchedDivision: staffInAllowedDiv ? (staffInAllowedDiv.divisionId || staffInAllowedDiv.division) : null,
            allowedDivisions: STAFF_DIVISIONS
        });
    } catch (err) {
        console.error('Profile fetch error:', err);
        res.status(500).json({ error: 'Failed to fetch profile' });
    }
});

// ─── ATC Booking Proxy ─────────────────────────────────────────
app.get('/api/atc/bookings', async (req, res) => {
    const token = req.headers.authorization;
    const apiKey = req.headers['x-api-key'] || req.query.apiKey;
    try {
        const headers = {};
        if (token) headers['Authorization'] = token;
        if (apiKey) headers['apiKey'] = apiKey;
        const params = new URLSearchParams(req.query);
        const response = await fetch(`https://api.ivao.aero/v2/atc/bookings?${params}`, { headers });
        const data = await response.json();
        if (!response.ok) return res.status(response.status).json(data);
        res.json(data);
    } catch (err) {
        res.status(500).json({ error: 'Failed to fetch ATC bookings' });
    }
});

app.get('/api/atc/bookings/me', async (req, res) => {
    const token = req.headers.authorization;
    if (!token) return res.status(401).json({ error: 'Not authenticated' });
    try {
        const response = await fetch('https://api.ivao.aero/v2/users/me/atc/bookings', {
            headers: { 'Authorization': token }
        });
        const data = await response.json();
        if (!response.ok) return res.status(response.status).json(data);
        res.json(data);
    } catch (err) {
        res.status(500).json({ error: 'Failed to fetch your bookings' });
    }
});

app.post('/api/atc/bookings', async (req, res) => {
    const token = req.headers.authorization;
    if (!token) return res.status(401).json({ error: 'Not authenticated' });
    try {
        const response = await fetch('https://api.ivao.aero/v2/atc/bookings', {
            method: 'POST',
            headers: { 'Authorization': token, 'Content-Type': 'application/json' },
            body: JSON.stringify(req.body)
        });
        const data = await response.json();
        if (!response.ok) return res.status(response.status).json(data);
        res.status(201).json(data);
    } catch (err) {
        res.status(500).json({ error: 'Failed to create ATC booking' });
    }
});

app.delete('/api/atc/bookings/:id', async (req, res) => {
    const token = req.headers.authorization;
    if (!token) return res.status(401).json({ error: 'Not authenticated' });
    try {
        const response = await fetch(`https://api.ivao.aero/v2/atc/bookings/${req.params.id}`, {
            method: 'DELETE',
            headers: { 'Authorization': token }
        });
        if (response.status === 204) return res.json({ success: true });
        const data = await response.json();
        if (!response.ok) return res.status(response.status).json(data);
        res.json(data);
    } catch (err) {
        res.status(500).json({ error: 'Failed to delete ATC booking' });
    }
});

// ─── Helper: doc to plain object ──────────────────────────────
function docToEvent(doc) {
    return { id: doc.id, ...doc.data() };
}

// ─── Work Planning API ─────────────────────────────────────────
// GET /api/workplan?zone=TH   (zone optional)
app.get('/api/workplan', async (req, res) => {
    try {
        const { zone } = req.query;
        let snapshot;
        if (zone && ['IN', 'XE', 'TH', 'ID'].includes(zone.toUpperCase())) {
            snapshot = await workplanCol().where('zone', '==', zone.toUpperCase()).get();
        } else {
            snapshot = await workplanCol().get();
        }
        const tasks = snapshot.docs.map(d => ({ id: d.id, ...d.data() }));
        tasks.sort((a, b) => (a.updatedAt || '').localeCompare(b.updatedAt || ''));
        res.json(tasks);
    } catch (err) {
        console.error('GET /api/workplan error:', err);
        res.status(500).json({ error: 'Failed to fetch work plan', detail: err.message });
    }
});

// GET /api/workplan/:id
app.get('/api/workplan/:id', async (req, res) => {
    try {
        const doc = await workplanCol().doc(req.params.id).get();
        if (!doc.exists) return res.status(404).json({ error: 'Task not found' });
        res.json({ id: doc.id, ...doc.data() });
    } catch (err) {
        res.status(500).json({ error: 'Failed to fetch task' });
    }
});

// POST /api/workplan   (staff only)
app.post('/api/workplan', requireStaff, async (req, res) => {
    try {
        const id = uuidv4();
        const allowedZones = ['IN', 'XE', 'TH', 'ID'];
        const zone = (req.body.zone || '').toUpperCase();
        if (!allowedZones.includes(zone)) {
            return res.status(400).json({ error: 'Invalid zone. Must be IN, XE, TH, or ID.' });
        }
        if (!req.body.title) {
            return res.status(400).json({ error: 'Title is required' });
        }
        const task = {
            zone,
            title: req.body.title,
            assignee: req.body.assignee || '',
            airport: (req.body.airport || '').toUpperCase(),
            sector: req.body.sector || '',
            dateStart: req.body.dateStart || null,
            dateEnd: req.body.dateEnd || null,
            status: req.body.status || 'planned',
            notes: req.body.notes || '',
            createdBy: req.ivaoUser?.vid || 'unknown',
            createdByName: req.ivaoUser ? `${req.ivaoUser.firstName} ${req.ivaoUser.lastName}` : 'Unknown',
            createdAt: new Date().toISOString(),
            updatedAt: new Date().toISOString()
        };
        await workplanCol().doc(id).set(task);
        res.status(201).json({ id, ...task });
    } catch (err) {
        console.error('POST /api/workplan error:', err);
        res.status(500).json({ error: 'Failed to create task' });
    }
});

// PUT /api/workplan/:id   (staff only)
app.put('/api/workplan/:id', requireStaff, async (req, res) => {
    try {
        const ref = workplanCol().doc(req.params.id);
        const doc = await ref.get();
        if (!doc.exists) return res.status(404).json({ error: 'Task not found' });
        const update = {
            ...req.body,
            updatedAt: new Date().toISOString(),
            updatedBy: req.ivaoUser?.vid || 'unknown'
        };
        if (update.zone) update.zone = update.zone.toUpperCase();
        if (update.airport) update.airport = update.airport.toUpperCase();
        await ref.set(update, { merge: true });
        const updated = await ref.get();
        res.json({ id: updated.id, ...updated.data() });
    } catch (err) {
        res.status(500).json({ error: 'Failed to update task' });
    }
});

// DELETE /api/workplan/:id   (staff only)
app.delete('/api/workplan/:id', requireStaff, async (req, res) => {
    try {
        const ref = workplanCol().doc(req.params.id);
        const doc = await ref.get();
        if (!doc.exists) return res.status(404).json({ error: 'Task not found' });
        await ref.delete();
        res.json({ success: true });
    } catch (err) {
        res.status(500).json({ error: 'Failed to delete task' });
    }
});

// ─── Events API ────────────────────────────────────────────────
app.get('/api/events', async (req, res) => {
    try {
        const { type, status, search } = req.query;
        let query = eventsCol();

        let snapshot;
        if (type && type !== 'all') {
            snapshot = await query.where('type', '==', type).get();
        } else {
            snapshot = await query.get();
        }

        let events = snapshot.docs.map(docToEvent);

        if (search) {
            const q = search.toLowerCase();
            events = events.filter(e =>
                (e.title || '').toLowerCase().includes(q) ||
                (e.departureIcao || '').toLowerCase().includes(q) ||
                (e.arrivalIcao || '').toLowerCase().includes(q) ||
                (e.description || '').toLowerCase().includes(q)
            );
        }

        if (status && status !== 'all') {
            const now = new Date();
            events = events.filter(e => {
                const start = new Date(e.dateStart);
                const end = new Date(e.dateEnd);
                if (status === 'upcoming') return start > now;
                if (status === 'live') return start <= now && end >= now;
                if (status === 'completed') return end < now;
                return true;
            });
        }

        events.sort((a, b) => new Date(a.dateStart) - new Date(b.dateStart));
        res.json(events);
    } catch (err) {
        console.error('GET /api/events error:', err);
        res.status(500).json({ error: 'Failed to fetch events', detail: err.message });
    }
});

app.get('/api/events/:id', async (req, res) => {
    try {
        const doc = await eventsCol().doc(req.params.id).get();
        if (!doc.exists) return res.status(404).json({ error: 'Event not found' });
        res.json(docToEvent(doc));
    } catch (err) {
        res.status(500).json({ error: 'Failed to fetch event' });
    }
});

app.post('/api/events', requireStaff, async (req, res) => {
    try {
        const id = uuidv4();
        const newEvent = {
            ...req.body,
            createdAt: new Date().toISOString(),
        };
        await eventsCol().doc(id).set(newEvent);
        res.status(201).json({ id, ...newEvent });
    } catch (err) {
        console.error('POST /api/events error:', err);
        res.status(500).json({ error: 'Failed to create event' });
    }
});

app.put('/api/events/:id', requireStaff, async (req, res) => {
    try {
        const ref = eventsCol().doc(req.params.id);
        const doc = await ref.get();
        if (!doc.exists) return res.status(404).json({ error: 'Event not found' });

        const update = { ...req.body };
        await ref.set(update, { merge: true });
        const updated = await ref.get();
        res.json(docToEvent(updated));
    } catch (err) {
        res.status(500).json({ error: 'Failed to update event' });
    }
});

app.delete('/api/events/:id', requireStaff, async (req, res) => {
    try {
        const ref = eventsCol().doc(req.params.id);
        const doc = await ref.get();
        if (!doc.exists) return res.status(404).json({ error: 'Event not found' });
        await ref.delete();
        res.json({ success: true });
    } catch (err) {
        res.status(500).json({ error: 'Failed to delete event' });
    }
});

app.post('/api/events/:id/book', async (req, res) => {
    try {
        const ref = eventsCol().doc(req.params.id);
        const doc = await ref.get();
        if (!doc.exists) return res.status(404).json({ error: 'Event not found' });

        const event = doc.data();
        const { slotIndex, userId, userName } = req.body;

        if (slotIndex < 0 || slotIndex >= event.slots.length)
            return res.status(400).json({ error: 'Invalid slot index' });
        if (event.slots[slotIndex].userId)
            return res.status(400).json({ error: 'Slot already booked' });

        event.slots[slotIndex].userId = String(userId);
        event.slots[slotIndex].userName = userName;

        await ref.update({ slots: event.slots });
        res.json({ id: req.params.id, ...event });
    } catch (err) {
        res.status(500).json({ error: 'Failed to book slot' });
    }
});

app.post('/api/events/:id/unbook', async (req, res) => {
    try {
        const ref = eventsCol().doc(req.params.id);
        const doc = await ref.get();
        if (!doc.exists) return res.status(404).json({ error: 'Event not found' });

        const event = doc.data();
        const { slotIndex, userId } = req.body;

        if (slotIndex < 0 || slotIndex >= event.slots.length)
            return res.status(400).json({ error: 'Invalid slot index' });
        if (String(event.slots[slotIndex].userId) !== String(userId))
            return res.status(403).json({ error: 'Not your booking' });

        event.slots[slotIndex].userId = null;
        event.slots[slotIndex].userName = null;

        await ref.update({ slots: event.slots });
        res.json({ id: req.params.id, ...event });
    } catch (err) {
        res.status(500).json({ error: 'Failed to unbook slot' });
    }
});

// ─── Stats ─────────────────────────────────────────────────────
app.get('/api/stats', async (req, res) => {
    try {
        const snapshot = await eventsCol().get();
        const events = snapshot.docs.map(docToEvent);
        const now = new Date();

        res.json({
            total: events.length,
            upcoming: events.filter(e => new Date(e.dateStart) > now).length,
            live: events.filter(e => new Date(e.dateStart) <= now && new Date(e.dateEnd) >= now).length,
            completed: events.filter(e => new Date(e.dateEnd) < now).length,
            totalSlots: events.reduce((sum, e) => sum + (e.slots?.length || 0), 0),
            bookedSlots: events.reduce((sum, e) => sum + (e.slots?.filter(s => s.userId)?.length || 0), 0)
        });
    } catch (err) {
        res.status(500).json({ error: 'Failed to fetch stats' });
    }
});

// ─── SPA Fallback ──────────────────────────────────────────────
app.get('*', (req, res) => {
    res.sendFile(path.join(__dirname, 'public', 'index.html'));
});

// ─── Start ─────────────────────────────────────────────────────
if (!process.env.VERCEL) {
    app.listen(PORT, () => {
        console.log(`
  ╔══════════════════════════════════════════════╗
  ║   ✈️  IVAO Event Scheduler                   ║
  ║   🌐 http://localhost:${PORT}                   ║
  ║   📦 Backend API ready (Firebase)            ║
  ╚══════════════════════════════════════════════╝
        `);
    });
}

module.exports = app;