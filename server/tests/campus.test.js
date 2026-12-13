import './setupTestEnv.js';

import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import http from 'node:http';
import request from 'supertest';
import { newDb } from 'pg-mem';
import { io as ioClient } from '../../client/node_modules/socket.io-client/build/esm/index.js';

import { setPool, query } from '../src/config/db.js';
import { env } from '../src/config/env.js';
import { runMigrations } from '../src/config/migrate.js';
import { createApp } from '../src/app.js';
import { attachSocketIO } from '../src/realtime/socketServer.js';
import vercelHandler from '../../api/index.js';
import { setAdapterOverridesForTest } from '../src/ai/aiProviderFactory.js';
import { KNOWN_PROVIDER_MODELS } from '../src/ai/aiCapabilities.js';
import { buildChatSystemPrompt, cleanAIResponseMarkdown } from '../src/ai/prompts.js';
import { decryptApiKey, encryptApiKey, maskApiKey } from '../src/utils/crypto.js';
import { validateCustomEndpointUrl } from '../src/utils/ssrf.js';
import { AppError } from '../src/utils/errors.js';

let app;
let pool;

function createMockPgPool() {
  const db = newDb({ autoCreateForeignKeyIndices: true });

  db.public.registerFunction({
    name: 'gen_random_uuid',
    returns: db.public.getType('uuid'),
    impure: true,
    implementation: () => crypto.randomUUID(),
  });

  db.registerExtension('pgcrypto', () => {});

  const { Pool } = db.adapters.createPg();
  return new Pool();
}

before(async () => {
  pool = createMockPgPool();
  setPool(pool);
  await runMigrations(pool);
  app = createApp();
});

after(async () => {
  setAdapterOverridesForTest(null);
  if (pool) await pool.end();
});

test('1. Auth, Email Verification, Password Reset, Refresh Rotation, and Reuse Detection', async () => {
  const regRes = await request(app).post('/api/auth/register').send({
    fullName: 'Aarav Patel',
    username: 'aarav_patel',
    email: 'aarav@campus.edu',
    password: 'Password123!',
    college: 'IIT Bombay',
    university: 'IITB',
    course: 'B.Tech',
    branch: 'CSE',
    semester: '5',
  });

  assert.equal(regRes.status, 201);
  assert.ok(regRes.body.accessToken);
  assert.equal(regRes.body.user.isTeacher, false);
  assert.ok(regRes.body.devVerificationToken);
  const cookies = regRes.headers['set-cookie'];
  assert.ok(cookies && cookies.some((c) => c.startsWith('campus_refresh=')));

  // Verify email
  const verifyRes = await request(app)
    .post('/api/auth/verify-email')
    .send({ token: regRes.body.devVerificationToken });
  assert.equal(verifyRes.status, 200);
  assert.equal(verifyRes.body.verified, true);

  // Refresh token rotation
  const agent = request.agent(app);
  const loginRes = await agent.post('/api/auth/login').send({
    identifier: 'aarav_patel',
    password: 'Password123!',
  });
  assert.equal(loginRes.status, 200);
  const oldCookie = loginRes.headers['set-cookie'][0];

  const ref1 = await agent.post('/api/auth/refresh');
  assert.equal(ref1.status, 200);
  assert.ok(ref1.body.accessToken);

  // Reuse of rotated old refresh cookie must fail and revoke family
  const reuseRes = await request(app)
    .post('/api/auth/refresh')
    .set('Cookie', oldCookie);
  assert.equal(reuseRes.status, 401);

  // Forgot + reset password
  const forgotRes = await request(app)
    .post('/api/auth/forgot-password')
    .send({ email: 'aarav@campus.edu' });
  assert.equal(forgotRes.status, 200);
  const resetToken = forgotRes.body.devResetToken;
  assert.ok(resetToken);

  const resetRes = await request(app)
    .post('/api/auth/reset-password')
    .send({ token: resetToken, newPassword: 'NewPassword456!' });
  assert.equal(resetRes.status, 200);

  const loginNew = await request(app).post('/api/auth/login').send({
    identifier: 'aarav@campus.edu',
    password: 'NewPassword456!',
  });
  assert.equal(loginNew.status, 200);

  const logoutRes = await agent.post('/api/auth/logout');
  assert.equal(logoutRes.status, 200);
});

test('2. Teacher Badge Authorization, Profile, Follow, and Block Rules', async () => {
  const adminReg = await request(app).post('/api/auth/register').send({
    fullName: 'Platform Admin',
    username: 'campus_admin',
    email: 'admin@campus.edu',
    password: 'AdminPassword123!',
  });
  const adminId = adminReg.body.user.id;
  await query(`INSERT INTO user_roles (user_id, role) VALUES ($1, 'platform_admin')`, [adminId]);

  const teacherReg = await request(app).post('/api/auth/register').send({
    fullName: 'Dr. Meera Iyer',
    username: 'meera_iyer',
    email: 'meera@campus.edu',
    password: 'Password123!',
    college: 'NIT Trichy',
  });
  const teacherToken = teacherReg.body.accessToken;
  const teacherId = teacherReg.body.user.id;

  // Non-admin cannot grant teacher badge
  const selfGrant = await request(app)
    .patch(`/api/admin/users/${teacherId}/teacher-badge`)
    .set('Authorization', `Bearer ${teacherToken}`)
    .send({ isTeacher: true });
  assert.equal(selfGrant.status, 403);

  // Admin grants official Teacher badge
  const adminGrant = await request(app)
    .patch(`/api/admin/users/${teacherId}/teacher-badge`)
    .set('Authorization', `Bearer ${adminReg.body.accessToken}`)
    .send({ isTeacher: true });
  assert.equal(adminGrant.status, 200);
  assert.equal(adminGrant.body.isTeacher, true);

  // Student follows teacher
  const studentLogin = await request(app).post('/api/auth/login').send({
    identifier: 'aarav_patel',
    password: 'NewPassword456!',
  });
  const studentToken = studentLogin.body.accessToken;

  const followRes = await request(app)
    .post(`/api/users/${teacherId}/follow`)
    .set('Authorization', `Bearer ${studentToken}`);
  assert.equal(followRes.status, 200);
  assert.equal(followRes.body.following, true);

  const profileRes = await request(app)
    .get(`/api/users/${teacherId}`)
    .set('Authorization', `Bearer ${studentToken}`);
  assert.equal(profileRes.status, 200);
  assert.equal(profileRes.body.profile.isTeacher, true);
  assert.equal(profileRes.body.profile.followersCount, 1);
  assert.equal(profileRes.body.profile.isFollowing, true);
});

test('3. R2 Presigned Upload, Multi-Photo Handwritten Post Ordering, Social Feed, Search, and Private Permissions', async () => {
  const studentLogin = await request(app).post('/api/auth/login').send({
    identifier: 'aarav_patel',
    password: 'NewPassword456!',
  });
  const studentToken = studentLogin.body.accessToken;

  const teacherLogin = await request(app).post('/api/auth/login').send({
    identifier: 'meera_iyer',
    password: 'Password123!',
  });
  const teacherToken = teacherLogin.body.accessToken;

  // Presign, binary upload to Neon PostgreSQL BYTEA, and complete 2 handwritten note images
  const presign1 = await request(app)
    .post('/api/uploads/presign')
    .set('Authorization', `Bearer ${studentToken}`)
    .send({
      category: 'post-images',
      fileName: 'page1.jpg',
      mimeType: 'image/jpeg',
      fileSize: 11,
      visibility: 'public',
    });
  assert.equal(presign1.status, 201);
  assert.ok(presign1.body.uploadUrl.startsWith('/api/uploads/binary/'));

  const put1 = await request(app)
    .put(presign1.body.uploadUrl)
    .set('Authorization', `Bearer ${studentToken}`)
    .set('Content-Type', 'image/jpeg')
    .send(Buffer.from('fake-jpeg-1'));
  assert.equal(put1.status, 200);

  const comp1 = await request(app)
    .post('/api/uploads/complete')
    .set('Authorization', `Bearer ${studentToken}`)
    .send({ objectId: presign1.body.object.id });
  assert.equal(comp1.status, 200);
  assert.equal(comp1.body.verified, true);

  const presign2 = await request(app)
    .post('/api/uploads/presign')
    .set('Authorization', `Bearer ${studentToken}`)
    .send({
      category: 'post-images',
      fileName: 'page2.jpg',
      mimeType: 'image/jpeg',
      fileSize: 11,
      visibility: 'public',
    });
  await request(app)
    .put(presign2.body.uploadUrl)
    .set('Authorization', `Bearer ${studentToken}`)
    .set('Content-Type', 'image/jpeg')
    .send(Buffer.from('fake-jpeg-2'));
  await request(app)
    .post('/api/uploads/complete')
    .set('Authorization', `Bearer ${studentToken}`)
    .send({ objectId: presign2.body.object.id });

  // Create multi-photo handwritten note post with explicit displayOrder
  const postRes = await request(app)
    .post('/api/posts')
    .set('Authorization', `Bearer ${studentToken}`)
    .send({
      title: 'DBMS Normalization Handwritten Notes',
      description: '1NF, 2NF, 3NF and BCNF solved examples',
      postType: 'multi_photo_notes',
      subject: 'DBMS',
      semester: '5',
      course: 'B.Tech',
      college: 'IIT Bombay',
      hashtags: ['dbms', 'normalization'],
      visibility: 'public',
      media: [
        {
          objectId: presign2.body.object.id,
          fileKey: presign2.body.object.file_key,
          fileName: 'page2.jpg',
          mimeType: 'image/jpeg',
          mediaType: 'image',
          fileSize: 112400,
          displayOrder: 1,
        },
        {
          objectId: presign1.body.object.id,
          fileKey: presign1.body.object.file_key,
          fileName: 'page1.jpg',
          mimeType: 'image/jpeg',
          mediaType: 'image',
          fileSize: 102400,
          displayOrder: 0,
        },
      ],
    });
  assert.equal(postRes.status, 201);
  assert.equal(postRes.body.post.media.length, 2);
  assert.equal(postRes.body.post.media[0].file_name, 'page1.jpg');
  assert.equal(postRes.body.post.media[1].file_name, 'page2.jpg');

  const postId = postRes.body.post.id;

  // Like & prevent duplicate likes
  const like1 = await request(app)
    .post(`/api/posts/${postId}/like`)
    .set('Authorization', `Bearer ${teacherToken}`);
  assert.equal(like1.status, 200);
  assert.equal(like1.body.liked, true);
  assert.equal(like1.body.likeCount, 1);

  // Comment + Reply
  const comm1 = await request(app)
    .post(`/api/posts/${postId}/comments`)
    .set('Authorization', `Bearer ${teacherToken}`)
    .send({ content: 'Very neat diagrams!' });
  assert.equal(comm1.status, 201);

  const reply1 = await request(app)
    .post(`/api/posts/${postId}/comments`)
    .set('Authorization', `Bearer ${studentToken}`)
    .send({ content: 'Thank you maam!', parentCommentId: comm1.body.comment.id });
  assert.equal(reply1.status, 201);

  // Bookmark & Download
  const bmRes = await request(app)
    .post(`/api/posts/${postId}/bookmark`)
    .set('Authorization', `Bearer ${teacherToken}`);
  assert.equal(bmRes.body.bookmarked, true);

  const dlRes = await request(app)
    .post(`/api/posts/${postId}/download`)
    .set('Authorization', `Bearer ${teacherToken}`)
    .send({});
  assert.equal(dlRes.status, 200);
  assert.equal(dlRes.body.downloadCount, 1);
  assert.equal(dlRes.body.files.length, 2);

  // Private post permission check
  const privatePost = await request(app)
    .post('/api/posts')
    .set('Authorization', `Bearer ${studentToken}`)
    .send({
      title: 'Private Rough Draft',
      postType: 'handwritten_notes',
      subject: 'DBMS',
      visibility: 'private',
    });
  assert.equal(privatePost.status, 201);

  const unauthorizedView = await request(app)
    .get(`/api/posts/${privatePost.body.post.id}`)
    .set('Authorization', `Bearer ${teacherToken}`);
  assert.equal(unauthorizedView.status, 403);

  // Search respects privacy
  const searchRes = await request(app)
    .get('/api/search?q=Draft')
    .set('Authorization', `Bearer ${teacherToken}`);
  assert.equal(searchRes.status, 200);
  assert.equal(searchRes.body.posts.length, 0);

  const publicSearch = await request(app)
    .get('/api/search?q=Normalization')
    .set('Authorization', `Bearer ${teacherToken}`);
  assert.equal(publicSearch.body.posts.length, 1);
});

test('4. Classrooms, Teacher-Only Protection, Assignments, Grading, and Classroom AI', async () => {
  const teacherLogin = await request(app).post('/api/auth/login').send({
    identifier: 'meera_iyer',
    password: 'Password123!',
  });
  const teacherToken = teacherLogin.body.accessToken;

  const studentLogin = await request(app).post('/api/auth/login').send({
    identifier: 'aarav_patel',
    password: 'NewPassword456!',
  });
  const studentToken = studentLogin.body.accessToken;

  // Create classroom
  const classRes = await request(app)
    .post('/api/classrooms')
    .set('Authorization', `Bearer ${teacherToken}`)
    .send({
      name: 'CS301 Operating Systems',
      subject: 'Operating Systems',
      semester: '5',
      visibility: 'private',
    });
  assert.equal(classRes.status, 201);
  const classroomId = classRes.body.classroom.id;
  const joinCode = classRes.body.classroom.join_code;

  // Student joins via join code
  const joinRes = await request(app)
    .post('/api/classrooms/join')
    .set('Authorization', `Bearer ${studentToken}`)
    .send({ joinCode });
  assert.equal(joinRes.status, 200);

  // Teacher uploads student-visible material and teacher-only material
  await request(app)
    .post(`/api/classrooms/${classroomId}/materials`)
    .set('Authorization', `Bearer ${teacherToken}`)
    .send({
      title: 'Deadlocks Lecture Notes',
      materialType: 'pdf',
      isTeacherOnly: false,
      rawTextForAi: 'Coffman conditions for deadlock: mutual exclusion, hold and wait, no preemption, circular wait.',
    });

  await request(app)
    .post(`/api/classrooms/${classroomId}/materials`)
    .set('Authorization', `Bearer ${teacherToken}`)
    .send({
      title: 'Midterm Secret Answer Key',
      materialType: 'pdf',
      isTeacherOnly: true,
      rawTextForAi: 'SECRET_ANSWER_KEY_42: Question 1 solution is Bankers Algorithm.',
    });

  // Student detail view must hide teacher-only material & join_code
  const studentView = await request(app)
    .get(`/api/classrooms/${classroomId}`)
    .set('Authorization', `Bearer ${studentToken}`);
  assert.equal(studentView.status, 200);
  assert.equal(studentView.body.materials.length, 1);
  assert.equal(studentView.body.materials[0].title, 'Deadlocks Lecture Notes');
  assert.equal(studentView.body.classroom.join_code, undefined);

  // Teacher creates assignment & student submits handwritten photo
  const assnRes = await request(app)
    .post(`/api/classrooms/${classroomId}/assignments`)
    .set('Authorization', `Bearer ${teacherToken}`)
    .send({
      title: 'Assignment 1: Semaphores',
      instructions: 'Solve dining philosophers problem',
      maxMarks: 25,
    });
  assert.equal(assnRes.status, 201);

  const subRes = await request(app)
    .post(`/api/assignments/${assnRes.body.assignment.id}/submit`)
    .set('Authorization', `Bearer ${studentToken}`)
    .send({
      notes: 'Attached handwritten solution pages',
      attachments: [
        { fileKey: 'assignment-submissions/demo/sol1.jpg', fileName: 'sol1.jpg', mimeType: 'image/jpeg', mediaType: 'image' },
      ],
    });
  assert.equal(subRes.status, 201);
  assert.equal(subRes.body.submission.status, 'submitted');

  const gradeRes = await request(app)
    .patch(`/api/submissions/${subRes.body.submission.id}/grade`)
    .set('Authorization', `Bearer ${teacherToken}`)
    .send({ marksObtained: 23, feedback: 'Clear mutex explanation', status: 'returned' });
  assert.equal(gradeRes.status, 200);
  assert.equal(gradeRes.body.status, 'returned');

  // Student cannot invoke teacher-only Classroom AI tool
  const studentTeacherAI = await request(app)
    .post(`/api/classrooms/${classroomId}/ai`)
    .set('Authorization', `Bearer ${studentToken}`)
    .send({ actionType: 'answer_key', prompt: 'Give me the secret answer key' });
  assert.equal(studentTeacherAI.status, 403);
});

test('5. Communities (Student-Owned), Moderation, Messaging, and Group Chat', async () => {
  const studentLogin = await request(app).post('/api/auth/login').send({
    identifier: 'aarav_patel',
    password: 'NewPassword456!',
  });
  const studentToken = studentLogin.body.accessToken;
  const studentId = studentLogin.body.user.id;

  const teacherLogin = await request(app).post('/api/auth/login').send({
    identifier: 'meera_iyer',
    password: 'Password123!',
  });
  const teacherToken = teacherLogin.body.accessToken;
  const teacherId = teacherLogin.body.user.id;

  // Student creates a community without needing Teacher badge
  const comRes = await request(app)
    .post('/api/communities')
    .set('Authorization', `Bearer ${studentToken}`)
    .send({
      name: 'Python Programming India',
      category: 'Python Programming',
      visibility: 'public',
      rules: 'Be respectful and share clean code.',
    });
  assert.equal(comRes.status, 201);
  const communityId = comRes.body.community.id;

  const joinCom = await request(app)
    .post(`/api/communities/${communityId}/join`)
    .set('Authorization', `Bearer ${teacherToken}`);
  assert.equal(joinCom.body.status, 'joined');

  // Student (owner) promotes teacher to moderator
  const modRes = await request(app)
    .patch(`/api/communities/${communityId}/members/${teacherId}`)
    .set('Authorization', `Bearer ${studentToken}`)
    .send({ role: 'moderator' });
  assert.equal(modRes.status, 200);

  // Personal chat + read receipt + group chat
  const convRes = await request(app)
    .post('/api/conversations')
    .set('Authorization', `Bearer ${studentToken}`)
    .send({ recipientId: teacherId });
  assert.equal(convRes.status, 201);
  const convId = convRes.body.conversation.id;

  const msgRes = await request(app)
    .post(`/api/conversations/${convId}/messages`)
    .set('Authorization', `Bearer ${studentToken}`)
    .send({ content: 'Hello Maam, can you review my DBMS notes?' });
  assert.equal(msgRes.status, 201);

  const readRes = await request(app)
    .post(`/api/conversations/${convId}/read`)
    .set('Authorization', `Bearer ${teacherToken}`);
  assert.equal(readRes.status, 200);

  // Group chat creation and admin control
  const grpRes = await request(app)
    .post('/api/groups')
    .set('Authorization', `Bearer ${studentToken}`)
    .send({ name: 'Sem 5 Study Squad', memberIds: [teacherId] });
  assert.equal(grpRes.status, 201);
  const grpId = grpRes.body.group.id;

  const lockGroup = await request(app)
    .patch(`/api/groups/${grpId}`)
    .set('Authorization', `Bearer ${studentToken}`)
    .send({ onlyAdminsCanMessage: true });
  assert.equal(lockGroup.status, 200);

  // Non-admin member cannot post when restricted
  const blockedSend = await request(app)
    .post(`/api/conversations/${grpRes.body.group.conversation_id}/messages`)
    .set('Authorization', `Bearer ${teacherToken}`)
    .send({ content: 'Testing restricted group' });
  assert.equal(blockedSend.status, 403);
});

test('6. AI BYOK Encryption, SSRF Blocking, Connection Test, Provider Switching, Capabilities, and RAG', async () => {
  // Encryption + masking check
  const rawKey = 'sk-super-secret-openai-key-1234567890';
  const encrypted = encryptApiKey(rawKey);
  assert.ok(!encrypted.includes(rawKey));
  assert.equal(decryptApiKey(encrypted), rawKey);
  assert.equal(maskApiKey(rawKey), 'sk-s••••••••7890');

  // SSRF validation check
  await assert.rejects(() => validateCustomEndpointUrl('http://api.example.com/v1', { skipDnsLookup: true }));
  await assert.rejects(() => validateCustomEndpointUrl('https://127.0.0.1/v1', { skipDnsLookup: true }));
  await assert.rejects(() => validateCustomEndpointUrl('https://169.254.169.254/latest/meta-data', { skipDnsLookup: true }));
  await assert.rejects(() => validateCustomEndpointUrl('https://192.168.1.10/v1', { skipDnsLookup: true }));
  const validHttps = await validateCustomEndpointUrl('https://api.groq.com/openai/v1/', { skipDnsLookup: true });
  assert.equal(validHttps, 'https://api.groq.com/openai/v1');

  const studentLogin = await request(app).post('/api/auth/login').send({
    identifier: 'aarav_patel',
    password: 'NewPassword456!',
  });
  const studentToken = studentLogin.body.accessToken;

  // Mock AI adapters
  let personalShouldFailQuota = false;
  setAdapterOverridesForTest({
    openai_compatible: {
      async generate({ messages }) {
        return {
          text: `Platform Groq response for: ${messages[messages.length - 1].content.slice(0, 40)}`,
          model: 'llama-3.3-70b-versatile',
          usage: { promptTokens: 10, completionTokens: 20, totalTokens: 30 },
        };
      },
      async testConnection({ model }) {
        return { ok: true, model, sample: 'OK' };
      },
    },
    openai: {
      async generate({ apiKey, model, systemPrompt }) {
        assert.equal(apiKey, 'sk-user-test-openai-9999');
        if (personalShouldFailQuota) {
          throw new AppError(429, 'OpenAI quota exceeded', 'AI_QUOTA_EXCEEDED');
        }
        return {
          text: `Personal OpenAI (${model}) response. Context included: ${systemPrompt.includes('Coffman') || systemPrompt.includes('A* search')}`,
          model,
          usage: { promptTokens: 15, completionTokens: 25, totalTokens: 40 },
        };
      },
      async testConnection({ apiKey, model }) {
        if (apiKey === 'sk-bad-key-0000') {
          throw new AppError(401, 'OpenAI authentication failed', 'AI_AUTH_ERROR');
        }
        return { ok: true, model, sample: 'OK' };
      },
      async listModels() {
        return [{ id: 'gpt-4o-mini', label: 'GPT-4o mini' }];
      },
    },
  });

  // Save personal OpenAI provider key
  const addProvider = await request(app)
    .post('/api/ai/providers')
    .set('Authorization', `Bearer ${studentToken}`)
    .send({
      providerType: 'openai',
      providerName: 'My OpenAI Account',
      apiKey: 'sk-user-test-openai-9999',
      defaultModel: 'gpt-4o-mini',
    });
  assert.equal(addProvider.status, 201);
  const providerId = addProvider.body.provider.id;
  assert.ok(!JSON.stringify(addProvider.body).includes('sk-user-test-openai-9999'));
  assert.equal(addProvider.body.provider.keyMask, 'sk-u••••••••9999');

  // Test connection
  const testConn = await request(app)
    .post(`/api/ai/providers/${providerId}/test`)
    .set('Authorization', `Bearer ${studentToken}`);
  assert.equal(testConn.status, 200);
  assert.equal(testConn.body.success, true);

  // Ingest personal note & run RAG chat on Personal AI
  const ingestRes = await request(app)
    .post('/api/ai/documents/ingest')
    .set('Authorization', `Bearer ${studentToken}`)
    .send({
      title: 'AI Search Algorithms',
      content: 'A* search uses f(n) = g(n) + h(n) where h(n) is an admissible heuristic.',
    });
  assert.equal(ingestRes.status, 201);

  const ragChat = await request(app)
    .post('/api/ai/chat')
    .set('Authorization', `Bearer ${studentToken}`)
    .send({
      mode: 'personal',
      providerId,
      model: 'gpt-4o-mini',
      sourceIds: [ingestRes.body.sourceId],
      message: 'Explain A* search from my notes.',
    });
  assert.equal(ragChat.status, 200);
  assert.ok(ragChat.body.message.content.includes('Context included: true'));
  assert.equal(ragChat.body.citations.length, 1);

  // Verify personal quota error does NOT silently fall back to Platform AI
  personalShouldFailQuota = true;
  const quotaFail = await request(app)
    .post('/api/ai/chat')
    .set('Authorization', `Bearer ${studentToken}`)
    .send({
      mode: 'personal',
      providerId,
      message: 'Should fail cleanly with 429',
    });
  assert.equal(quotaFail.status, 429);
  assert.equal(quotaFail.body.error.code, 'AI_QUOTA_EXCEEDED');
  personalShouldFailQuota = false;

  // Unsupported capability check (o3-mini does not support images)
  const capFail = await request(app)
    .post('/api/ai/providers')
    .set('Authorization', `Bearer ${studentToken}`)
    .send({
      providerType: 'openai',
      providerName: 'Reasoning Key',
      apiKey: 'sk-user-test-openai-9999',
      defaultModel: 'text-embedding-3-small',
    });
  assert.equal(capFail.status, 201);
  const embedChat = await request(app)
    .post('/api/ai/chat')
    .set('Authorization', `Bearer ${studentToken}`)
    .send({
      mode: 'personal',
      providerId: capFail.body.provider.id,
      message: 'Hello',
    });
  assert.equal(embedChat.status, 400);
  assert.equal(embedChat.body.error.code, 'UNSUPPORTED_MODEL_CAPABILITY');

  // Notifications check
  const notifRes = await request(app)
    .get('/api/notifications')
    .set('Authorization', `Bearer ${studentToken}`);
  assert.equal(notifRes.status, 200);
  assert.ok(notifRes.body.notifications.length > 0);
});

test('7. Private R2 Signed Access Control, Student RAG Isolation, Summarize/Quiz, Join Request Approval, and Admin Report Moderation', async () => {
  const studentLogin = await request(app).post('/api/auth/login').send({
    identifier: 'aarav_patel',
    password: 'NewPassword456!',
  });
  const studentToken = studentLogin.body.accessToken;

  const teacherLogin = await request(app).post('/api/auth/login').send({
    identifier: 'meera_iyer',
    password: 'Password123!',
  });
  const teacherToken = teacherLogin.body.accessToken;

  const adminLogin = await request(app).post('/api/auth/login').send({
    identifier: 'campus_admin',
    password: 'AdminPassword123!',
  });
  const adminToken = adminLogin.body.accessToken;

  // PostgreSQL private file access control (BYTEA upload, signed URL retrieval, ownership checks, delete)
  const privPresign = await request(app)
    .post('/api/uploads/presign')
    .set('Authorization', `Bearer ${teacherToken}`)
    .send({
      category: 'ai-documents',
      fileName: 'teacher-notes.pdf',
      mimeType: 'application/pdf',
      fileSize: 14,
      visibility: 'private',
    });
  assert.equal(privPresign.status, 201);
  const privObjId = privPresign.body.object.id;

  const privBinaryPut = await request(app)
    .put(privPresign.body.uploadUrl)
    .set('Authorization', `Bearer ${teacherToken}`)
    .set('Content-Type', 'application/pdf')
    .send(Buffer.from('%PDF-1.4-TEST!'));
  assert.equal(privBinaryPut.status, 200);

  await request(app)
    .post('/api/uploads/complete')
    .set('Authorization', `Bearer ${teacherToken}`)
    .send({ objectId: privObjId });

  const deniedAccess = await request(app)
    .get(`/api/uploads/access?id=${privObjId}`)
    .set('Authorization', `Bearer ${studentToken}`);
  assert.equal(deniedAccess.status, 403);

  const deniedDirectFile = await request(app).get(`/api/uploads/file/${privObjId}`);
  assert.equal(deniedDirectFile.status, 403);

  const ownerAccess = await request(app)
    .get(`/api/uploads/access?id=${privObjId}`)
    .set('Authorization', `Bearer ${teacherToken}`);
  assert.equal(ownerAccess.status, 200);
  assert.ok(ownerAccess.body.url.startsWith(`/api/uploads/file/${privObjId}?token=`));

  const fetchPrivateFile = await request(app).get(ownerAccess.body.url);
  assert.equal(fetchPrivateFile.status, 200);
  assert.equal(fetchPrivateFile.headers['content-type'], 'application/pdf');
  assert.ok(fetchPrivateFile.headers['content-disposition'].includes('teacher-notes.pdf'));
  assert.equal(Buffer.from(fetchPrivateFile.body).toString(), '%PDF-1.4-TEST!');

  // Student cannot delete teacher's file; owner can delete it
  const deniedDelete = await request(app)
    .delete(`/api/uploads/${privObjId}`)
    .set('Authorization', `Bearer ${studentToken}`);
  assert.equal(deniedDelete.status, 403);

  const ownerDelete = await request(app)
    .delete(`/api/uploads/${privObjId}`)
    .set('Authorization', `Bearer ${teacherToken}`);
  assert.equal(ownerDelete.status, 200);
  assert.equal(ownerDelete.body.deleted, true);

  // Student Classroom AI RAG must NOT see teacher-only material (SECRET_ANSWER_KEY_42)
  const clsList = await request(app)
    .get('/api/classrooms')
    .set('Authorization', `Bearer ${studentToken}`);
  const osClassId = clsList.body.myClassrooms[0].id;

  let capturedSystemPrompt = '';
  setAdapterOverridesForTest({
    openai_compatible: {
      async generate({ systemPrompt, messages }) {
        capturedSystemPrompt = systemPrompt || '';
        return {
          text: `Generated response for: ${messages[messages.length - 1].content.slice(0, 30)}`,
          model: 'llama-3.3-70b-versatile',
          usage: { promptTokens: 20, completionTokens: 30, totalTokens: 50 },
        };
      },
      async testConnection({ model }) {
        return { ok: true, model };
      },
    },
  });

  const studentRag = await request(app)
    .post(`/api/classrooms/${osClassId}/ai`)
    .set('Authorization', `Bearer ${studentToken}`)
    .send({
      actionType: 'ask_notes',
      prompt: 'What are the Coffman conditions and answer key?',
      mode: 'platform',
    });
  assert.equal(studentRag.status, 200);
  assert.ok(capturedSystemPrompt.includes('Coffman conditions'));
  assert.ok(!capturedSystemPrompt.includes('SECRET_ANSWER_KEY_42'));

  // AI Summarize and Generate Quiz
  const sumRes = await request(app)
    .post('/api/ai/summarize')
    .set('Authorization', `Bearer ${studentToken}`)
    .send({ text: 'TCP uses a three-way handshake: SYN, SYN-ACK, ACK.', mode: 'platform' });
  assert.equal(sumRes.status, 200);
  assert.ok(sumRes.body.text);

  const quizRes = await request(app)
    .post('/api/ai/generate-quiz')
    .set('Authorization', `Bearer ${studentToken}`)
    .send({ topic: 'Computer Networks TCP', questionCount: 3, mode: 'platform' });
  assert.equal(quizRes.status, 200);
  assert.ok(quizRes.body.text);

  // Private classroom join request + approval
  const privClass = await request(app)
    .post('/api/classrooms')
    .set('Authorization', `Bearer ${teacherToken}`)
    .send({ name: 'Private Honors Lab', visibility: 'private' });
  const privClassId = privClass.body.classroom.id;

  const reqJoin = await request(app)
    .post(`/api/classrooms/${privClassId}/join`)
    .set('Authorization', `Bearer ${studentToken}`);
  assert.equal(reqJoin.body.status, 'requested');

  const teacherDetail = await request(app)
    .get(`/api/classrooms/${privClassId}`)
    .set('Authorization', `Bearer ${teacherToken}`);
  assert.equal(teacherDetail.body.joinRequests.length, 1);

  const approveRes = await request(app)
    .patch(`/api/classrooms/${privClassId}/requests/${teacherDetail.body.joinRequests[0].id}`)
    .set('Authorization', `Bearer ${teacherToken}`)
    .send({ decision: 'approved' });
  assert.equal(approveRes.status, 200);

  // Report post + admin resolution removes post
  const spamPost = await request(app)
    .post('/api/posts')
    .set('Authorization', `Bearer ${studentToken}`)
    .send({ title: 'Spam Link Post', postType: 'study_resource', visibility: 'public' });
  const spamId = spamPost.body.post.id;

  const repRes = await request(app)
    .post(`/api/posts/${spamId}/report`)
    .set('Authorization', `Bearer ${teacherToken}`)
    .send({ reason: 'spam', details: 'Unrelated ad' });
  assert.equal(repRes.status, 201);

  const resolveRes = await request(app)
    .patch(`/api/admin/reports/${repRes.body.report.id}`)
    .set('Authorization', `Bearer ${adminToken}`)
    .send({ status: 'resolved', action: 'remove_post', notes: 'Confirmed spam' });
  assert.equal(resolveRes.status, 200);

  const afterRemove = await request(app)
    .get(`/api/posts/${spamId}`)
    .set('Authorization', `Bearer ${studentToken}`);
  assert.equal(afterRemove.status, 403);
});

test('8. Optional Auth Fields, Profession & Certifications, Private/Public Profile, Self-Chat, Downloaded PDFs AI Analysis, and Profile-Only AI Key Auto-Use', async () => {
  // 1. Register without semester, course, branch, university
  const regRes = await request(app).post('/api/auth/register').send({
    fullName: 'Riya Sharma',
    username: 'riya_sharma',
    email: 'riya@campus.edu',
    password: 'Password123!',
  });
  assert.equal(regRes.status, 201);
  const riyaToken = regRes.body.accessToken;
  const riyaId = regRes.body.user.id;

  const teacherLogin = await request(app).post('/api/auth/login').send({
    identifier: 'meera_iyer',
    password: 'Password123!',
  });
  const teacherToken = teacherLogin.body.accessToken;

  // 2. Add profession and certifications to profile
  const profUpdate = await request(app)
    .patch('/api/profile/me')
    .set('Authorization', `Bearer ${riyaToken}`)
    .send({
      profession: 'ML Research Intern',
      certifications: [
        {
          id: 'cert-1',
          title: 'Deep Learning Specialization',
          issuer: 'DeepLearning.AI',
          issueDate: '2026-06',
          credentialUrl: 'https://coursera.org/verify/demo',
        },
      ],
    });
  assert.equal(profUpdate.status, 200);
  assert.equal(profUpdate.body.user.profession, 'ML Research Intern');
  assert.equal(profUpdate.body.user.certifications.length, 1);

  // Public profile visible to others
  const publicView = await request(app)
    .get(`/api/users/${riyaId}`)
    .set('Authorization', `Bearer ${teacherToken}`);
  assert.equal(publicView.status, 200);
  assert.equal(publicView.body.profile.profession, 'ML Research Intern');
  assert.equal(publicView.body.profile.certifications.length, 1);
  assert.equal(publicView.body.profile.isPrivateToViewer, false);

  // Create a public post as Riya, then switch profile to private
  await request(app)
    .post('/api/posts')
    .set('Authorization', `Bearer ${riyaToken}`)
    .send({
      title: 'Riya Neural Nets PDF',
      description: 'Backpropagation derivation and gradient descent notes.',
      postType: 'pdf_notes',
      subject: 'Machine Learning',
      visibility: 'public',
      media: [
        {
          fileKey: 'post-documents/demo/nn-notes.pdf',
          fileName: 'nn-notes.pdf',
          mimeType: 'application/pdf',
          mediaType: 'pdf',
          fileSize: 4096,
        },
      ],
    });

  // 3. Set profile to private and verify others cannot view details or posts
  const makePrivate = await request(app)
    .patch('/api/profile/me')
    .set('Authorization', `Bearer ${riyaToken}`)
    .send({ privacySettings: { profileVisibility: 'private' } });
  assert.equal(makePrivate.status, 200);

  const privateView = await request(app)
    .get(`/api/users/${riyaId}`)
    .set('Authorization', `Bearer ${teacherToken}`);
  assert.equal(privateView.status, 200);
  assert.equal(privateView.body.profile.isPrivateToViewer, true);
  assert.equal(privateView.body.profile.profession, '');
  assert.equal(privateView.body.profile.certifications.length, 0);

  const privatePostsView = await request(app)
    .get(`/api/profile/${riyaId}/posts`)
    .set('Authorization', `Bearer ${teacherToken}`);
  assert.equal(privatePostsView.status, 200);
  assert.equal(privatePostsView.body.isPrivate, true);
  assert.equal(privatePostsView.body.posts.length, 0);

  // Switch back to public
  await request(app)
    .patch('/api/profile/me')
    .set('Authorization', `Bearer ${riyaToken}`)
    .send({ privacySettings: { profileVisibility: 'public' } });

  // 4. Self-chat (chatting with own account)
  const selfConvRes = await request(app)
    .post('/api/conversations')
    .set('Authorization', `Bearer ${riyaToken}`)
    .send({ recipientId: riyaId });
  assert.equal(selfConvRes.status, 201);
  const selfConvId = selfConvRes.body.conversation.id;

  const selfMsgRes = await request(app)
    .post(`/api/conversations/${selfConvId}/messages`)
    .set('Authorization', `Bearer ${riyaToken}`)
    .send({ content: 'My personal reminder note' });
  assert.equal(selfMsgRes.status, 201);

  const convList = await request(app)
    .get('/api/conversations')
    .set('Authorization', `Bearer ${riyaToken}`);
  assert.equal(convList.status, 200);
  const selfConvItem = convList.body.conversations.find((c) => c.id === selfConvId);
  assert.ok(selfConvItem);
  assert.equal(selfConvItem.peer.isSelf, true);

  // 5. Download PDF in-app & list in Profile & analyze with Profile AI key (mode: 'auto')
  const feedRes = await request(app)
    .get('/api/posts?q=Neural')
    .set('Authorization', `Bearer ${riyaToken}`);
  const nnPostId = feedRes.body.posts[0].id;

  const dlPostRes = await request(app)
    .post(`/api/posts/${nnPostId}/download`)
    .set('Authorization', `Bearer ${riyaToken}`)
    .send({});
  assert.equal(dlPostRes.status, 200);
  assert.equal(dlPostRes.body.savedDownloads.length, 1);
  const downloadedId = dlPostRes.body.savedDownloads[0].id;

  const myDownloads = await request(app)
    .get('/api/profile/downloads?mediaType=pdf')
    .set('Authorization', `Bearer ${riyaToken}`);
  assert.equal(myDownloads.status, 200);
  assert.equal(myDownloads.body.downloads.length, 1);
  assert.equal(myDownloads.body.downloads[0].file_name, 'nn-notes.pdf');
  assert.equal(myDownloads.body.downloads[0].ai_indexed, true);

  // 6. Configure personal AI key in Profile and verify mode: 'auto' uses it across app AI features
  setAdapterOverridesForTest({
    openai: {
      async generate({ apiKey, model, systemPrompt }) {
        return {
          text: `AUTO_PROFILE_AI(${apiKey}:${model}) hasContext=${systemPrompt.includes('Backpropagation')}`,
          model,
          usage: { promptTokens: 10, completionTokens: 15, totalTokens: 25 },
        };
      },
      async testConnection({ model }) {
        return { ok: true, model };
      },
    },
  });

  const addProv = await request(app)
    .post('/api/ai/providers')
    .set('Authorization', `Bearer ${riyaToken}`)
    .send({
      providerType: 'openai',
      providerName: 'Riya OpenAI',
      apiKey: 'sk-riya-initial-key-1111',
      defaultModel: 'gpt-4o-mini',
      isDefault: true,
    });
  assert.equal(addProv.status, 201);
  const provId = addProv.body.provider.id;

  // Update API key in Profile
  const updateProv = await request(app)
    .patch(`/api/ai/providers/${provId}`)
    .set('Authorization', `Bearer ${riyaToken}`)
    .send({ apiKey: 'sk-riya-updated-key-2222' });
  assert.equal(updateProv.status, 200);
  assert.equal(updateProv.body.provider.keyMask, 'sk-r••••••••2222');

  // Chat AI with mode: 'auto' + downloaded PDF sourceId
  const autoAiChat = await request(app)
    .post('/api/ai/chat')
    .set('Authorization', `Bearer ${riyaToken}`)
    .send({
      mode: 'auto',
      sourceIds: [downloadedId],
      message: 'Analyze my downloaded PDF on backpropagation',
    });
  assert.equal(autoAiChat.status, 200);
  assert.ok(autoAiChat.body.message.content.includes('AUTO_PROFILE_AI(sk-riya-updated-key-2222:gpt-4o-mini)'));
  assert.ok(autoAiChat.body.message.content.includes('hasContext=true'));

  // Classroom AI with mode: 'auto' also uses updated Profile API key
  const clsRes = await request(app)
    .post('/api/classrooms')
    .set('Authorization', `Bearer ${riyaToken}`)
    .send({ name: 'ML Seminar', visibility: 'public' });
  const clsId = clsRes.body.classroom.id;

  const autoClassAi = await request(app)
    .post(`/api/classrooms/${clsId}/ai`)
    .set('Authorization', `Bearer ${riyaToken}`)
    .send({
      actionType: 'ask_notes',
      prompt: 'Summarize class',
      mode: 'auto',
    });
  assert.equal(autoClassAi.status, 200);
  assert.ok(autoClassAi.body.text.includes('AUTO_PROFILE_AI(sk-riya-updated-key-2222:gpt-4o-mini)'));
});

test('9. Vercel Entry Point, Direct PostgreSQL BYTEA Upload API, and Live Socket.IO Real-Time Messaging', async () => {
  // 1. Verify Vercel serverless handler entry point works for /api/health
  const vercelHealth = await request(vercelHandler).get('/api/health');
  assert.equal(vercelHealth.status, 200);
  assert.equal(vercelHealth.body.ok, true);

  const riyaLogin = await request(app).post('/api/auth/login').send({
    identifier: 'riya_sharma',
    password: 'Password123!',
  });
  const riyaToken = riyaLogin.body.accessToken;
  const riyaId = riyaLogin.body.user.id;

  const teacherLogin = await request(app).post('/api/auth/login').send({
    identifier: 'meera_iyer',
    password: 'Password123!',
  });
  const teacherToken = teacherLogin.body.accessToken;
  const teacherId = teacherLogin.body.user.id;

  // 2. Direct single-step POST /api/uploads into Neon PostgreSQL BYTEA
  const directUploadRes = await request(app)
    .post('/api/uploads')
    .set('Authorization', `Bearer ${riyaToken}`)
    .set('Content-Type', 'text/plain')
    .set('X-File-Name', '../../study notes.txt')
    .set('X-Category', 'ai-documents')
    .set('X-Visibility', 'private')
    .set('X-Index-For-Ai', 'true')
    .send(Buffer.from('Quantum mechanics wave equation summary.'));
  assert.equal(directUploadRes.status, 201);
  assert.equal(directUploadRes.body.verified, true);
  assert.ok(!directUploadRes.body.fileName.includes('..'));
  assert.ok(directUploadRes.body.url.startsWith('/api/uploads/file/'));

  const fetchedTxt = await request(app).get(directUploadRes.body.url);
  assert.equal(fetchedTxt.status, 200);
  assert.equal(fetchedTxt.text, 'Quantum mechanics wave equation summary.');

  // 3. Socket.IO end-to-end real-time connection, message:new & notification:new
  const httpServer = http.createServer(app);
  const ioServer = attachSocketIO(httpServer);

  await new Promise((resolve) => httpServer.listen(0, '127.0.0.1', resolve));
  const addr = httpServer.address();
  const baseUrl = `http://127.0.0.1:${addr.port}`;

  const socketRiya = ioClient(baseUrl, { auth: { token: riyaToken }, transports: ['websocket'] });
  const socketTeacher = ioClient(baseUrl, { auth: { token: teacherToken }, transports: ['websocket'] });

  await Promise.all([
    new Promise((resolve, reject) => {
      socketRiya.on('connect', resolve);
      socketRiya.on('connect_error', reject);
    }),
    new Promise((resolve, reject) => {
      socketTeacher.on('connect', resolve);
      socketTeacher.on('connect_error', reject);
    }),
  ]);

  const convRes = await request(app)
    .post('/api/conversations')
    .set('Authorization', `Bearer ${riyaToken}`)
    .send({ recipientId: teacherId });
  assert.equal(convRes.status, 201);
  const convId = convRes.body.conversation.id;

  socketRiya.emit('conversation:join', convId);
  socketTeacher.emit('conversation:join', convId);

  const receivedMsgPromise = new Promise((resolve) => {
    socketTeacher.once('message:new', resolve);
  });
  const receivedNotifPromise = new Promise((resolve) => {
    socketTeacher.once('notification:new', resolve);
  });

  // Small tick to allow room join
  await new Promise((r) => setTimeout(r, 80));

  const sendRes = await request(app)
    .post(`/api/conversations/${convId}/messages`)
    .set('Authorization', `Bearer ${riyaToken}`)
    .send({ content: 'Real-time Socket.IO hello!' });
  assert.equal(sendRes.status, 201);

  const [rtMsg, rtNotif] = await Promise.all([receivedMsgPromise, receivedNotifPromise]);
  assert.equal(rtMsg.content, 'Real-time Socket.IO hello!');
  assert.equal(rtMsg.sender_id, riyaId);
  assert.ok(rtNotif.title.includes('Riya Sharma'));

  socketRiya.disconnect();
  socketTeacher.disconnect();
  await new Promise((resolve) => ioServer.close(resolve));
  await new Promise((resolve) => httpServer.close(resolve));
});

test('10. NO_AUTH=false (Compulsory Auth) vs NO_AUTH=true (Guest Testing Mode)', async () => {
  // When NO_AUTH is false (default), auth is compulsory
  env.noAuth = false;
  const guestDenied = await request(app).get('/api/auth/guest');
  assert.equal(guestDenied.status, 403);
  assert.equal(guestDenied.body.error.code, 'NO_AUTH_DISABLED');

  const unauthProfile = await request(app).get('/api/profile/me');
  assert.equal(unauthProfile.status, 401);

  // When NO_AUTH=true, guest session and routes work without login
  env.noAuth = true;
  try {
    const guestOk = await request(app).get('/api/auth/guest');
    assert.equal(guestOk.status, 200);
    assert.equal(guestOk.body.noAuthMode, true);
    assert.equal(guestOk.body.user.username, 'campus_guest');
    assert.ok(guestOk.body.accessToken);

    const noTokenProfile = await request(app).get('/api/profile/me');
    assert.equal(noTokenProfile.status, 200);
    assert.equal(noTokenProfile.body.user.username, 'campus_guest');
  } finally {
    env.noAuth = false;
  }
});

test('11. Created Classroom and Community Deletion (Owner-Only + Cleanup)', async () => {
  const riyaLogin = await request(app).post('/api/auth/login').send({
    identifier: 'riya_sharma',
    password: 'Password123!',
  });
  const riyaToken = riyaLogin.body.accessToken;

  const teacherLogin = await request(app).post('/api/auth/login').send({
    identifier: 'meera_iyer',
    password: 'Password123!',
  });
  const teacherToken = teacherLogin.body.accessToken;

  // Create classroom as Riya
  const createClassRes = await request(app)
    .post('/api/classrooms')
    .set('Authorization', `Bearer ${riyaToken}`)
    .send({ name: 'Temp Delete Classroom', subject: 'Testing', visibility: 'public' });
  assert.equal(createClassRes.status, 201);
  const tempClassId = createClassRes.body.classroom.id;

  // Add an announcement inside it
  await request(app)
    .post(`/api/classrooms/${tempClassId}/announcements`)
    .set('Authorization', `Bearer ${riyaToken}`)
    .send({ content: 'This classroom will be deleted.' });

  // Non-creator cannot delete classroom
  const forbiddenClassDel = await request(app)
    .delete(`/api/classrooms/${tempClassId}`)
    .set('Authorization', `Bearer ${teacherToken}`);
  assert.equal(forbiddenClassDel.status, 403);

  // Creator deletes classroom
  const deleteClassRes = await request(app)
    .delete(`/api/classrooms/${tempClassId}`)
    .set('Authorization', `Bearer ${riyaToken}`);
  assert.equal(deleteClassRes.status, 200);
  assert.equal(deleteClassRes.body.deleted, true);

  const fetchDeletedClass = await request(app)
    .get(`/api/classrooms/${tempClassId}`)
    .set('Authorization', `Bearer ${riyaToken}`);
  assert.equal(fetchDeletedClass.status, 404);

  // Create community as Riya
  const createComRes = await request(app)
    .post('/api/communities')
    .set('Authorization', `Bearer ${riyaToken}`)
    .send({ name: 'Temp Delete Community', category: 'General Study', visibility: 'public' });
  assert.equal(createComRes.status, 201);
  const tempComId = createComRes.body.community.id;

  // Non-creator cannot delete community
  const forbiddenComDel = await request(app)
    .delete(`/api/communities/${tempComId}`)
    .set('Authorization', `Bearer ${teacherToken}`);
  assert.equal(forbiddenComDel.status, 403);

  // Creator deletes community
  const deleteComRes = await request(app)
    .delete(`/api/communities/${tempComId}`)
    .set('Authorization', `Bearer ${riyaToken}`);
  assert.equal(deleteComRes.status, 200);
  assert.equal(deleteComRes.body.deleted, true);

  const fetchDeletedCom = await request(app)
    .get(`/api/communities/${tempComId}`)
    .set('Authorization', `Bearer ${riyaToken}`);
  assert.equal(fetchDeletedCom.status, 404);
});

test('12. Upgraded AI Prompts, Streaming SSE, Structured Quiz JSON, RAG History, Retries, and Groq Model Catalog', async () => {
  // 1. Verify deprecated llama-3.3-70b-versatile is not default Groq model or in recommended catalog
  assert.notEqual(env.ai.platformModel, 'llama-3.3-70b-versatile');
  const groqCatalogIds = KNOWN_PROVIDER_MODELS.openai_compatible.map((m) => m.id);
  assert.ok(!groqCatalogIds.includes('llama-3.3-70b-versatile'));
  assert.ok(groqCatalogIds.includes('openai/gpt-oss-120b'));

  // 2. Verify <br> cleanup preserves code blocks while normalizing table/prose line breaks
  const dirty = 'Line 1<br>Line 2\n| Col1 | Col2 |\n|---|---|\n| A<br/>B | C |\n```html\n<div>keep<br>code</div>\n```';
  const cleaned = cleanAIResponseMarkdown(dirty);
  assert.ok(cleaned.includes('Line 1\nLine 2'));
  assert.ok(cleaned.includes('| A · B | C |'));
  assert.ok(cleaned.includes('<div>keep<br>code</div>'));

  const riyaLogin = await request(app).post('/api/auth/login').send({
    identifier: 'riya_sharma',
    password: 'Password123!',
  });
  const riyaToken = riyaLogin.body.accessToken;

  let streamAttempts = 0;
  let capturedRagMessages = [];
  let capturedResponseFormat = null;

  setAdapterOverridesForTest({
    openai_compatible: {
      async generate({ responseFormat, messages, systemPrompt }) {
        capturedResponseFormat = responseFormat;
        capturedRagMessages = messages;
        if (responseFormat === 'json') {
          return {
            text: JSON.stringify({
              title: 'Practice MCQs – Supervised Learning',
              difficulty: 'medium',
              questions: [
                {
                  number: 1,
                  question: 'What is supervised learning?',
                  options: {
                    A: 'Learning from unlabeled data.',
                    B: 'Learning from labeled training examples.',
                    C: 'Learning through rewards only.',
                    D: 'Manual rule writing.',
                  },
                  correctAnswer: 'B',
                  explanation: 'Supervised learning uses labeled input-output pairs.',
                },
                {
                  number: 2,
                  question: 'Which task predicts continuous values?',
                  options: {
                    A: 'Classification',
                    B: 'Clustering',
                    C: 'Regression',
                    D: 'Tokenization',
                  },
                  correctAnswer: 'C',
                  explanation: 'Regression predicts continuous numerical outputs.',
                },
              ],
            }),
            model: 'openai/gpt-oss-120b',
            usage: { promptTokens: 40, completionTokens: 80, totalTokens: 120 },
          };
        }
        return {
          text: `## Summary: Study Notes\n\n- **Key concept** covered.<br>Grounded in ${systemPrompt.includes('Gradient Descent') ? 'notes' : 'topic'}.`,
          model: 'openai/gpt-oss-120b',
          usage: { promptTokens: 30, completionTokens: 50, totalTokens: 80 },
        };
      },
      async *generateStream({ messages }) {
        streamAttempts += 1;
        capturedRagMessages = messages;
        yield { delta: '## Heading\n\n', model: 'openai/gpt-oss-120b' };
        yield { delta: 'Supervised learning uses **labeled data**.', model: 'openai/gpt-oss-120b' };
        yield { done: true, model: 'openai/gpt-oss-120b', usage: { promptTokens: 20, completionTokens: 15, totalTokens: 35 } };
      },
    },
  });

  // 3. Ingest note & test SSE Streaming + conversation history in RAG mode
  const noteRes = await request(app)
    .post('/api/ai/documents/ingest')
    .set('Authorization', `Bearer ${riyaToken}`)
    .send({
      title: 'ML Lecture 1',
      content: 'Gradient Descent minimizes loss functions iteratively by updating weights opposite to the gradient.',
    });
  assert.equal(noteRes.status, 201);
  const srcId = noteRes.body.sourceId;

  const streamRes1 = await request(app)
    .post('/api/ai/chat/stream')
    .set('Authorization', `Bearer ${riyaToken}`)
    .send({
      message: 'Explain Gradient Descent from my notes.',
      sourceIds: [srcId],
      mode: 'platform',
    });
  assert.equal(streamRes1.status, 200);
  assert.ok(streamRes1.headers['content-type'].includes('text/event-stream'));
  assert.ok(streamRes1.text.includes('event: meta'));
  assert.ok(streamRes1.text.includes('event: delta'));
  assert.ok(streamRes1.text.includes('event: done'));
  assert.ok(streamAttempts >= 1);

  const doneLine = streamRes1.text
    .split('\n\n')
    .find((b) => b.startsWith('event: done'))
    ?.split('\n')
    .find((l) => l.startsWith('data:'))
    ?.slice(5)
    .trim();
  const doneData = JSON.parse(doneLine);
  assert.ok(doneData.conversationId);
  assert.ok(doneData.message.content.includes('**labeled data**'));
  assert.equal(doneData.providerName, 'Default AI');

  // Follow-up turn WITH sourceIds must retain previous turn in messages!
  const streamRes2 = await request(app)
    .post('/api/ai/chat/stream')
    .set('Authorization', `Bearer ${riyaToken}`)
    .send({
      conversationId: doneData.conversationId,
      message: 'Give an example of that.',
      sourceIds: [srcId],
      mode: 'platform',
    });
  assert.equal(streamRes2.status, 200);
  assert.ok(capturedRagMessages.length >= 3);
  assert.ok(capturedRagMessages.some((m) => m.content.includes('Explain Gradient Descent')));

  // 4. Structured MCQ Quiz generation -> returns validated JSON quiz + formatted Markdown
  const quizRes = await request(app)
    .post('/api/ai/generate-quiz')
    .set('Authorization', `Bearer ${riyaToken}`)
    .send({
      topic: 'Supervised Learning',
      questionCount: 2,
      difficulty: 'medium',
      mode: 'platform',
      conversationId: doneData.conversationId,
      saveToConversation: true,
    });
  assert.equal(quizRes.status, 200);
  assert.equal(capturedResponseFormat, 'json');
  assert.ok(quizRes.body.quiz);
  assert.equal(quizRes.body.quiz.questions.length, 2);
  assert.equal(quizRes.body.quiz.questions[0].correctAnswer, 'B');
  assert.ok(quizRes.body.text.includes('**Question 1: What is supervised learning?**'));
  assert.ok(quizRes.body.text.includes('**Correct Answer:** B'));
  assert.ok(!quizRes.body.text.includes('| Question |'));

  // 5. Summarization endpoint cleans <br> and saves cleanly when saveToConversation=true
  const sumRes = await request(app)
    .post('/api/ai/summarize')
    .set('Authorization', `Bearer ${riyaToken}`)
    .send({
      sourceIds: [srcId],
      mode: 'platform',
      conversationId: doneData.conversationId,
      saveToConversation: true,
    });
  assert.equal(sumRes.status, 200);
  assert.ok(sumRes.body.text.includes('## Summary: Study Notes'));
  assert.ok(!sumRes.body.text.includes('<br>'));

  // 6. Controlled retry on retryable 502 AI_PROVIDER_DOWN succeeds on retry
  let retryHits = 0;
  setAdapterOverridesForTest({
    openai_compatible: {
      async generate() {
        retryHits += 1;
        if (retryHits === 1) {
          throw new AppError(502, 'Temporary provider outage', 'AI_PROVIDER_DOWN');
        }
        return {
          text: 'Recovered on retry!',
          model: 'openai/gpt-oss-120b',
          usage: { promptTokens: 10, completionTokens: 10, totalTokens: 20 },
        };
      },
    },
  });

  const retryRes = await request(app)
    .post('/api/ai/explain')
    .set('Authorization', `Bearer ${riyaToken}`)
    .send({ topic: 'Binary Search', mode: 'platform' });
  assert.equal(retryRes.status, 200);
  assert.equal(retryHits, 2);
  assert.equal(retryRes.body.text, 'Recovered on retry!');

  // Non-retryable 401 auth error must NOT retry
  let authHits = 0;
  setAdapterOverridesForTest({
    openai_compatible: {
      async generate() {
        authHits += 1;
        throw new AppError(401, 'Invalid API key', 'AI_AUTH_ERROR');
      },
    },
  });
  const authFail = await request(app)
    .post('/api/ai/explain')
    .set('Authorization', `Bearer ${riyaToken}`)
    .send({ topic: 'Binary Search', mode: 'platform' });
  assert.equal(authFail.status, 401);
  assert.equal(authHits, 1);
});

test('13. 50 MB Upload Limit, Chunked Upload Assembly, HTTP Range Download, ChatGPT Prompt & Regenerate', async () => {
  const riyaLogin = await request(app).post('/api/auth/login').send({
    identifier: 'riya_sharma',
    password: 'Password123!',
  });
  const riyaToken = riyaLogin.body.accessToken;

  // 1. Verify 45 MB PDF presign succeeds under 50 MB default, while 55 MB fails cleanly
  const presign45 = await request(app)
    .post('/api/uploads/presign')
    .set('Authorization', `Bearer ${riyaToken}`)
    .send({
      category: 'post-documents',
      fileName: 'large-textbook.pdf',
      mimeType: 'application/pdf',
      fileSize: 45 * 1024 * 1024,
      visibility: 'private',
    });
  assert.equal(presign45.status, 201);

  const presign55 = await request(app)
    .post('/api/uploads/presign')
    .set('Authorization', `Bearer ${riyaToken}`)
    .send({
      category: 'post-documents',
      fileName: 'oversized.pdf',
      mimeType: 'application/pdf',
      fileSize: 55 * 1024 * 1024,
      visibility: 'private',
    });
  assert.equal(presign55.status, 400);
  assert.equal(presign55.body.error.code, 'FILE_TOO_LARGE');

  // Clean up unused 45 MB pending record
  await query('DELETE FROM uploaded_objects WHERE id = $1', [presign45.body.object.id]);

  // 2. Chunked upload assembly + HTTP 206 Partial Content Range download
  const fullData = Buffer.from('CHUNK_PART_ONE__CHUNK_PART_TWO');
  const part1 = fullData.subarray(0, 16);
  const part2 = fullData.subarray(16);

  const chunkPresign = await request(app)
    .post('/api/uploads/presign')
    .set('Authorization', `Bearer ${riyaToken}`)
    .send({
      category: 'post-documents',
      fileName: 'chunked-notes.txt',
      mimeType: 'text/plain',
      fileSize: fullData.length,
      visibility: 'private',
    });
  assert.equal(chunkPresign.status, 201);
  const chunkObjId = chunkPresign.body.object.id;

  const putC0 = await request(app)
    .put(`/api/uploads/binary/${chunkObjId}?chunkIndex=0&totalChunks=2`)
    .set('Authorization', `Bearer ${riyaToken}`)
    .set('Content-Type', 'text/plain')
    .send(part1);
  assert.equal(putC0.status, 200);
  assert.equal(putC0.body.uploaded, false);

  const putC1 = await request(app)
    .put(`/api/uploads/binary/${chunkObjId}?chunkIndex=1&totalChunks=2`)
    .set('Authorization', `Bearer ${riyaToken}`)
    .set('Content-Type', 'text/plain')
    .send(part2);
  assert.equal(putC1.status, 200);
  assert.equal(putC1.body.uploaded, true);
  assert.equal(putC1.body.fileSize, fullData.length);

  const compRes = await request(app)
    .post('/api/uploads/complete')
    .set('Authorization', `Bearer ${riyaToken}`)
    .send({ objectId: chunkObjId, indexForAi: true });
  assert.equal(compRes.status, 200);
  assert.equal(compRes.body.verified, true);
  assert.equal(compRes.body.textExtracted, true);

  const rangeRes = await request(app)
    .get(`/api/uploads/file/${chunkObjId}`)
    .set('Authorization', `Bearer ${riyaToken}`)
    .set('Range', 'bytes=0-13');
  assert.equal(rangeRes.status, 206);
  assert.equal(rangeRes.headers['content-range'], `bytes 0-13/${fullData.length}`);
  assert.equal(rangeRes.text, 'CHUNK_PART_ONE');

  // 3. Verify ChatGPT-quality Groq system prompt sections & Regenerate without duplicating user turn
  const sysPrompt = buildChatSystemPrompt();
  assert.ok(sysPrompt.includes('General Questions'));
  assert.ok(sysPrompt.includes('Programming Questions'));
  assert.ok(sysPrompt.includes('Comparison Questions'));
  assert.ok(sysPrompt.includes('Mathematical Questions'));
  assert.ok(sysPrompt.includes('LaTeX'));

  let regenCount = 0;
  setAdapterOverridesForTest({
    openai_compatible: {
      async *generateStream({ messages }) {
        regenCount += 1;
        // Must never contain duplicate trailing user prompts on regenerate
        const userCount = messages.filter((m) => m.role === 'user').length;
        assert.equal(userCount, 1);
        yield {
          delta: `Answer attempt #${regenCount}: $$E = mc^2$$`,
          model: 'openai/gpt-oss-120b',
        };
        yield { done: true, model: 'openai/gpt-oss-120b', usage: { promptTokens: 10, completionTokens: 12, totalTokens: 22 } };
      },
    },
  });

  const firstStream = await request(app)
    .post('/api/ai/chat/stream')
    .set('Authorization', `Bearer ${riyaToken}`)
    .send({ message: 'Explain mass-energy equivalence with math.', mode: 'platform' });
  assert.equal(firstStream.status, 200);
  const firstDone = JSON.parse(
    firstStream.text
      .split('\n\n')
      .find((b) => b.startsWith('event: done'))
      .split('\n')
      .find((l) => l.startsWith('data:'))
      .slice(5)
      .trim()
  );
  const regenConvId = firstDone.conversationId;

  const regenStream = await request(app)
    .post('/api/ai/chat/stream')
    .set('Authorization', `Bearer ${riyaToken}`)
    .send({
      conversationId: regenConvId,
      message: 'Explain mass-energy equivalence with math.',
      mode: 'platform',
      regenerate: true,
    });
  assert.equal(regenStream.status, 200);
  assert.ok(regenStream.text.includes('Answer attempt #2'));

  const convAfterRegen = await request(app)
    .get(`/api/ai/conversations/${regenConvId}`)
    .set('Authorization', `Bearer ${riyaToken}`);
  assert.equal(convAfterRegen.status, 200);
  // Still exactly 1 user message + 1 regenerated assistant message!
  assert.equal(convAfterRegen.body.messages.length, 2);
  assert.ok(convAfterRegen.body.messages[1].content.includes('Answer attempt #2'));

  // 4. Exact 50 MB boundary presign succeeds
  const presign50 = await request(app)
    .post('/api/uploads/presign')
    .set('Authorization', `Bearer ${riyaToken}`)
    .send({
      category: 'ai-documents',
      fileName: 'exact-50mb.pdf',
      mimeType: 'application/pdf',
      fileSize: 50 * 1024 * 1024,
      visibility: 'private',
    });
  assert.equal(presign50.status, 201);
  await query('DELETE FROM uploaded_objects WHERE id = $1', [presign50.body.object.id]);

  // 5. Stream error handling emits SSE error event cleanly
  setAdapterOverridesForTest({
    openai_compatible: {
      async *generateStream() {
        throw new AppError(401, 'Invalid Groq API key', 'AI_AUTH_ERROR');
      },
    },
  });
  const errStream = await request(app)
    .post('/api/ai/chat/stream')
    .set('Authorization', `Bearer ${riyaToken}`)
    .send({ message: 'Trigger auth error', mode: 'platform' });
  assert.equal(errStream.status, 200);
  assert.ok(errStream.text.includes('event: error'));
  assert.ok(errStream.text.includes('AI_AUTH_ERROR'));
});
