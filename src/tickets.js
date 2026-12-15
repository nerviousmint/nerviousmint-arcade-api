import { createHmac } from 'node:crypto';
import { Hono } from 'hono';
import { getCurrentSession } from './auth.js';

const ticketTimeOut = 30_000

// signature = HMAC(secret, text); only the server knows TICKET_SECRET
function sign(text) {
    return createHmac('sha256', process.env.TICKET_SECRET).update(text).digest('hex');
}

// ticket = userId.expiresAt.signature, valid for 30 seconds
export function createTicket(userId) {
    const body = `${userId}.${Date.now() + ticketTimeOut}`;
    return `${body}.${sign(body)}`;
}

// returns userId if the ticket was signed by us and not expired, otherwise null
export function verifyTicket(ticket) {
    const [userId, expiresAt, signature] = String(ticket).split('.');
    if (signature !== sign(`${userId}.${expiresAt}`)) return null;
    if (Number(expiresAt) < Date.now()) return null;
    return userId;
}

export const ticketRoutes = new Hono();

// POST /api/tickets  (needs Authorization: Bearer <sessionId>)
ticketRoutes.post('/', async (context) => {
    const session = await getCurrentSession(context);
    if (!session) return context.json({ error: 'Authentication required' }, 401);
    return context.json({ ticket: createTicket(session.user._id) }, 200);
});
