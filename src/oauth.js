import { Hono } from 'hono';
import { getDatabase } from './db.js';
import { createSession, publicUser } from './auth.js';

export const oauthRoutes = new Hono();

//POST /api/auth/github
//body: { code } -- SvelteKit callback already checked state
oauthRoutes.post('/github', async (context) => {
    let body;
    try {
        body = await context.req.json();
    } catch {
        return context.json({ error: 'Request body must be valid JSON' }, 400);
    }
    const code = typeof body?.code === 'string' ? body.code : '';
    if (!code) {
        return context.json({ error: 'Missing code' }, 400);
    }

    //1. exchange code for access token (server only, secret never leaves API)
    const tokenResponse = await fetch('https://github.com/login/oauth/access_token', {
        method: 'POST',
        headers: { accept: 'application/json', 'content-type': 'application/json' },
        body: JSON.stringify({
            client_id: process.env.GITHUB_CLIENT_ID,
            client_secret: process.env.GITHUB_CLIENT_SECRET,
            code
        })
    });
    const tokenData = await tokenResponse.json();
    //GitHub returns 200 with { error } when code is bad or expired
    if (!tokenData.access_token) {
        return context.json({ error: 'GitHub rejected the login' }, 401);
    }

    //2. read the user's emails, keep only primary + verified
    const emailResponse = await fetch('https://api.github.com/user/emails', {
        headers: {
            authorization: `Bearer ${tokenData.access_token}`,
            accept: 'application/vnd.github+json',
            'user-agent': 'arcade-api'
        }
    });
    if (!emailResponse.ok) {
        return context.json({ error: 'Could not read GitHub email' }, 401);
    }
    const emails = await emailResponse.json();
    const primary = emails.find((entry) => entry.primary && entry.verified);
    if (!primary) {
        return context.json({ error: 'GitHub account has no verified primary email' }, 401);
    }

    //3. only existing accounts can use GitHub login (decided in WorkSplit)
    const database = getDatabase();
    const user = await database.collection('users').findOne({ email: primary.email.toLowerCase() });
    if (!user) {
        return context.json({ error: 'No account for this email' }, 404);
    }

    //4. same session as password login
    const sessionId = await createSession(user, database);
    return context.json({ user: publicUser(user), sessionId }, 200);
});