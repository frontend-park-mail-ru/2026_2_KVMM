'use strict';

const { createHash, randomUUID } = require('node:crypto');
const { json } = require('express');

const ADMIN_PATH = '/api/onlineconf/admin';
const ENTRIES_PATH = ADMIN_PATH + '/entries';
const ADMINS_PATH = ADMIN_PATH + '/admins';
const FLAG_CHECK_PATH = ADMIN_PATH + '/flags/:scope/:name/check';
const MOCK_CSRF_TOKEN = 'onlineconf-mock-csrf';
const MOCK_VIEWER_UID = '11111111-1111-4111-8111-111111111111';
const MOCK_BOOTSTRAP_UID = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const MOCK_PROFILE_IDS = new Map([[MOCK_VIEWER_UID, 42], [MOCK_BOOTSTRAP_UID, 1]]);
const SCOPES = new Set(['frontend', 'auth', 'user', 'posts', 'community', 'backend']);
const UUID_FORMAT = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const entries = [
    { uid: '11111111-1111-4111-8111-111111111111', scope: 'posts', name: 'likes_enabled', kind: 'flag', rollout: 100, include: [], exclude: [] },
    { uid: '22222222-2222-4222-8222-222222222222', scope: 'posts', name: 'max_text_length', kind: 'config', value: 256 },
    { uid: '33333333-3333-4333-8333-333333333333', scope: 'frontend', name: 'feed_title', kind: 'config', value: 'Лента' },
];

const admins = [
    { profile_uid: MOCK_BOOTSTRAP_UID, created_at: '2026-11-28T11:05:13Z', is_bootstrap: true },
];

function serializeEntry(entry) {
    if (entry.kind === 'config') {
        return entry;
    }
    return {
        ...entry,
        include: entry.include.length ? entry.include : undefined,
        exclude: entry.exclude.length ? entry.exclude : undefined,
    };
}

function listMockEntries(req, res) {
    const query = typeof req.query.q === 'string' ? req.query.q.trim().toLowerCase() : '';
    const scope = typeof req.query.scope === 'string' ? req.query.scope : '';
    const matchingEntries = entries.filter(entry =>
        (!scope || entry.scope === scope) && entry.name.toLowerCase().includes(query),
    );
    res.set('Cache-Control', 'private, no-store').json({ entries: matchingEntries.map(serializeEntry) });
}

function readUserIds(value, label) {
    if (!Array.isArray(value) || value.some(id => typeof id !== 'string' || !UUID_FORMAT.test(id))) {
        throw new Error('Списки включения и исключения должны содержать UUID');
    }
    const ids = value.map(id => id.toLowerCase());
    if (new Set(ids).size !== ids.length) {
        throw new Error('UUID повторяется в списке «' + label + '».');
    }
    return ids;
}

function readEntryValue({ scope, name, kind }, body) {
    if (!body || typeof body !== 'object') {
        throw new Error('Передайте данные ключа');
    }
    if (scope === 'posts' && name === 'likes_enabled' && kind !== 'flag') {
        throw new Error('posts.likes_enabled должен быть фича-флагом');
    }
    if (scope === 'posts' && name === 'max_text_length') {
        if (kind !== 'config' || !Number.isInteger(body.value) || body.value < 1 || body.value > 2048) {
            throw new Error('posts.max_text_length должен быть целым числом от 1 до 2048');
        }
    }

    if (kind === 'config') {
        if (!Object.hasOwn(body, 'value')) {
            throw new Error('Передайте значение конфига');
        }
        return { value: body.value };
    }

    const { rollout, include, exclude } = body;
    if (!Number.isInteger(rollout) || rollout < 0 || rollout > 100) {
        throw new Error('Процент раскатки должен быть целым числом от 0 до 100');
    }
    const includedIds = readUserIds(include, 'Принудительное включение');
    const excludedIds = readUserIds(exclude, 'Принудительное исключение');
    const excluded = new Set(excludedIds);
    const duplicate = includedIds.find(id => excluded.has(id));
    if (duplicate) {
        throw new Error('UUID ' + duplicate + ' указан в обоих списках. Оставьте его в одном списке.');
    }
    return { rollout, include: includedIds, exclude: excludedIds };
}

function createMockEntry(req, res) {
    const { scope, name, kind } = req.body ?? {};
    const keyName = typeof name === 'string' ? name.trim() : '';
    if (!SCOPES.has(scope) || !keyName || (kind !== 'config' && kind !== 'flag')) {
        res.status(400).json({ code: 'invalid_entry', message: 'Проверьте скоуп, имя и тип ключа' });
        return;
    }

    if (entries.some(entry => entry.scope === scope && entry.name === keyName)) {
        res.status(409).json({ code: 'entry_exists', message: 'Ключ с таким именем уже есть в этом скоупе' });
        return;
    }

    const metadata = { uid: randomUUID(), scope, name: keyName, kind };
    try {
        const entry = { ...metadata, ...readEntryValue(metadata, req.body) };
        entries.push(entry);
        res.status(201).json(serializeEntry(entry));
    } catch (error) {
        res.status(400).json({ code: 'invalid_entry', message: error.message });
    }
}

function updateMockEntry(req, res) {
    const index = entries.findIndex(entry => entry.uid === req.params.uid);
    if (index === -1) {
        res.status(404).json({ code: 'entry_not_found', message: 'Ключ не найден' });
        return;
    }

    try {
        const entry = entries[index];
        entries[index] = { ...entry, ...readEntryValue(entry, req.body) };
        res.json(serializeEntry(entries[index]));
    } catch (error) {
        res.status(400).json({ code: 'invalid_entry', message: error.message });
    }
}

function readMockAdminUid(value, res) {
    const uid = typeof value === 'string' ? value.trim().toLowerCase() : '';
    if (uid !== MOCK_VIEWER_UID) {
        const message = uid === MOCK_BOOTSTRAP_UID
            ? 'Доступ корневого администратора постоянный'
            : 'Пользователь с таким UUID не найден';
        res.status(400).json({ code: 'validation_error', message });
        return null;
    }
    return uid;
}

function grantMockAdmin(req, res) {
    const uid = readMockAdminUid(req.body?.profile_uid, res);
    if (!uid) {
        return;
    }
    if (admins.some(admin => admin.profile_uid === uid)) {
        res.status(409).json({ code: 'conflict', message: 'У пользователя уже есть доступ' });
        return;
    }
    const admin = { profile_uid: uid, created_at: new Date().toISOString(), is_bootstrap: false };
    admins.push(admin);
    res.status(201).json(admin);
}

function revokeMockAdmin(req, res) {
    const uid = readMockAdminUid(req.params.profile_uid, res);
    if (!uid) {
        return;
    }
    const index = admins.findIndex(admin => admin.profile_uid === uid);
    if (index === -1) {
        res.status(404).json({ code: 'not_found', message: 'Администратор не найден' });
        return;
    }
    admins.splice(index, 1);
    res.status(204).end();
}

function evaluateMockFlag(flag, profileUid) {
    const profileId = MOCK_PROFILE_IDS.get(profileUid);
    const bucketKey = flag.scope + '/' + flag.name + ':' + profileId;
    const bucket = Number(createHash('sha256').update(bucketKey).digest().readBigUInt64BE() % 100n);
    const reason = flag.exclude.includes(profileUid) ? 'exclude'
        : flag.include.includes(profileUid) ? 'include' : 'rollout';
    const enabled = reason === 'include' || (reason === 'rollout' && bucket < flag.rollout);
    return {
        scope: flag.scope, name: flag.name, profile_uid: profileUid,
        enabled, reason, rollout: flag.rollout, bucket,
    };
}

function checkMockFlag(req, res) {
    const { scope, name } = req.params;
    const profileUid = typeof req.query.profile_uid === 'string' ? req.query.profile_uid.trim().toLowerCase() : '';
    if (!SCOPES.has(scope) || !UUID_FORMAT.test(profileUid)) {
        res.status(400).json({ code: 'validation_error', message: 'Проверьте скоуп и UUID' });
        return;
    }
    const entry = entries.find(item => item.scope === scope && item.name === name);
    if (!entry) {
        res.status(404).json({ code: 'not_found', message: 'Ключ не найден' });
        return;
    }
    if (entry.kind !== 'flag' || !MOCK_PROFILE_IDS.has(profileUid)) {
        res.status(400).json({ code: 'validation_error', message: 'Укажите существующие флаг и пользователя' });
        return;
    }
    res.set('Cache-Control', 'private, no-store').json(evaluateMockFlag(entry, profileUid));
}

function mockLikesEnabled() {
    const flag = entries.find(entry => entry.scope === 'posts' && entry.name === 'likes_enabled' && entry.kind === 'flag');
    return !flag || evaluateMockFlag(flag, MOCK_VIEWER_UID).enabled;
}

function rejectDisabledLike(_req, res, next) {
    if (mockLikesEnabled()) {
        next();
        return;
    }
    res.status(403).json({ code: 'feature_disabled', message: 'Лайки сейчас недоступны' });
}

function registerOnlineConfMock(app, mode) {
    app.get('/api/posts/runtime', (_req, res) => {
        res.set('Cache-Control', 'private, no-store');
        if (mode === 'guest') {
            res.status(401).json({ code: 'unauthorized', message: 'Требуется вход' });
            return;
        }
        const limit = entries.find(entry =>
            entry.scope === 'posts' && entry.name === 'max_text_length' && entry.kind === 'config',
        );
        const runtime = { max_text_length: limit?.value ?? 256, likes_enabled: mockLikesEnabled() };
        for (const entry of entries) {
            if (entry.scope === 'frontend' || entry.scope === 'posts') {
                runtime[entry.scope + '.' + entry.name] = entry.kind === 'config'
                    ? entry.value : evaluateMockFlag(entry, MOCK_VIEWER_UID).enabled;
            }
        }
        res.json(runtime);
    });
    app.put('/api/posts/:uid/like', rejectDisabledLike);
    app.delete('/api/posts/:uid/like', rejectDisabledLike);
    app.get('/api/auth/me', (req, res, next) => {
        if (req.get('X-OnlineConf-Dev-Mock') !== '1') {
            next();
            return;
        }

        res.set('Cache-Control', 'private, no-store');
        if (mode === 'guest') {
            res.status(401).json({ code: 'unauthorized', message: 'Требуется вход' });
            return;
        }
        res.json({ csrf_token: MOCK_CSRF_TOKEN });
    });
    app.use(ADMIN_PATH, (req, res, next) => {
        if (mode === 'guest') {
            res.status(401).json({ code: 'unauthorized', message: 'Требуется вход' });
            return;
        }
        if (mode === 'member') {
            res.status(403).json({ code: 'forbidden', message: 'Нет доступа к OnlineConf' });
            return;
        }
        if (['POST', 'PATCH', 'DELETE'].includes(req.method) && req.get('X-CSRF-Token') !== MOCK_CSRF_TOKEN) {
            res.status(403).json({ code: 'csrf_failed', message: 'Не прошла проверка CSRF. Повторите попытку.' });
            return;
        }
        next();
    });
    app.get(ENTRIES_PATH, listMockEntries);
    app.post(ENTRIES_PATH, json(), createMockEntry);
    app.patch(ENTRIES_PATH + '/:uid', json(), updateMockEntry);
    app.get(ADMINS_PATH, (_req, res) => res.set('Cache-Control', 'private, no-store').json({ admins }));
    app.post(ADMINS_PATH, json(), grantMockAdmin);
    app.delete(ADMINS_PATH + '/:profile_uid', revokeMockAdmin);
    app.get(FLAG_CHECK_PATH, checkMockFlag);
}

module.exports = { registerOnlineConfMock };
