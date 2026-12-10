const { cert, getApps, initializeApp } = require('firebase-admin/app');
const { getAuth } = require('firebase-admin/auth');

function projectAuth() {
    const existing = getApps()[0];
    if (existing) return getAuth(existing);
    const credentials = JSON.parse(process.env.FIREBASE_ADMIN_SERVICE_ACCOUNT || '{}');
    if (credentials.project_id !== 'worsync') throw new Error('WorSync Firebase credentials required');
    return getAuth(initializeApp({ projectId: 'worsync', credential: cert(credentials) }));
}

module.exports = async (request, response) => {
    response.setHeader('Cache-Control', 'private, no-store');
    if (request.method !== 'POST') {
        response.setHeader('Allow', 'POST');
        return response.status(405).json({ error: 'Method not allowed.' });
    }
    const token = /^Bearer (\S+)$/.exec(request.headers.authorization || '')?.[1];
    if (!token) return response.status(401).json({ error: 'Sign in to WorSync first.' });

    let auth;
    try {
        auth = projectAuth();
    } catch {
        return response.status(503).json({ error: 'The registered user list has not been configured on Vercel.' });
    }

    let identity;
    try {
        identity = await auth.verifyIdToken(token, true);
    } catch {
        return response.status(401).json({ error: 'Your session could not be verified. Sign in again.' });
    }
    if (identity.admin !== true) return response.status(403).json({ error: 'WorSync admin access is required.' });

    try {
        const pageToken = request.body?.pageToken;
        if (pageToken !== undefined && (typeof pageToken !== 'string' || pageToken.length > 4096)) {
            return response.status(400).json({ error: 'Invalid page cursor.' });
        }
        const { users, pageToken: nextPageToken } = await auth.listUsers(50, pageToken);
        return response.status(200).json({
            users: users.map((user) => ({
                uid: user.uid,
                email: user.email ?? null,
                name: user.displayName ?? null,
                providers: user.providerData.map((provider) => provider.providerId),
                disabled: user.disabled,
                admin: user.customClaims?.admin === true,
                createdAt: user.metadata.creationTime ?? null
            })),
            nextPageToken: nextPageToken ?? null
        });
    } catch {
        return response.status(500).json({ error: 'Could not load users from Firebase Authentication.' });
    }
};
