import { z } from 'zod';
import { query, withTransaction } from '../config/db.js';
import { generateJoinCode } from '../utils/crypto.js';
import { asyncHandler, badRequest, forbidden, notFound } from '../utils/errors.js';
import { createNotification } from '../services/notificationService.js';
import { runRAGQuery } from '../ai/aiService.js';
import { indexDocumentChunks } from '../ai/documentRetrieval.js';
import { detectClassroomActionRules } from '../ai/prompts.js';
import { cleanupStoredFiles, extractAttachmentFileKeys } from '../storage/pgStorageService.js';

export const createClassroomSchema = z.object({
  name: z.string().trim().min(2).max(150),
  description: z.string().trim().max(2000).optional().default(''),
  subject: z.string().trim().max(120).optional().default(''),
  course: z.string().trim().max(120).optional().default(''),
  branch: z.string().trim().max(120).optional().default(''),
  semester: z.string().trim().max(40).optional().default(''),
  coverKey: z.string().max(350).optional().nullable(),
  visibility: z.enum(['public', 'private']).optional().default('private'),
  rules: z.string().trim().max(2000).optional().default(''),
});

export const updateClassroomSchema = createClassroomSchema.partial().extend({
  onlyAdminsCanPost: z.boolean().optional(),
  isArchived: z.boolean().optional(),
  regenerateJoinCode: z.boolean().optional(),
});

export const announcementSchema = z.object({
  title: z.string().trim().max(180).optional().default(''),
  content: z.string().trim().min(1).max(5000),
  isPinned: z.boolean().optional().default(false),
});

export const materialSchema = z.object({
  title: z.string().trim().min(1).max(180),
  description: z.string().trim().max(3000).optional().default(''),
  materialType: z.enum(['pdf', 'doc', 'handwritten_photos', 'image', 'link', 'presentation']),
  externalUrl: z.string().trim().max(500).optional().default(''),
  attachments: z.array(z.any()).max(25).optional().default([]),
  isTeacherOnly: z.boolean().optional().default(false),
  rawTextForAi: z.string().max(100000).optional().default(''),
});

export const assignmentSchema = z.object({
  title: z.string().trim().min(2).max(180),
  instructions: z.string().trim().max(6000).optional().default(''),
  attachments: z.array(z.any()).max(20).optional().default([]),
  answerKeyAttachments: z.array(z.any()).max(10).optional().default([]),
  dueDate: z.string().datetime().optional().nullable(),
  maxMarks: z.number().int().min(1).max(1000).optional().default(100),
});

export const submissionSchema = z.object({
  notes: z.string().trim().max(4000).optional().default(''),
  attachments: z.array(z.any()).min(1).max(20),
});

export const gradeSchema = z.object({
  marksObtained: z.number().min(0),
  feedback: z.string().trim().max(3000).optional().default(''),
  status: z.enum(['graded', 'returned']).optional().default('returned'),
});

export const classroomAISchema = z.object({
  actionType: z.enum([
    'ask_notes',
    'summarize',
    'explain',
    'revision_notes',
    'mcq',
    'quiz',
    'exam_prep',
    'lesson_plan',
    'answer_key',
    'draft_assignment',
    'grading_rubric',
    'draft_announcement',
    'classroom_activities',
  ]),
  prompt: z.string().trim().min(1).max(6000),
  mode: z.enum(['auto', 'platform', 'personal']).optional().default('auto'),
  providerId: z.string().uuid().optional().nullable(),
  model: z.string().trim().max(120).optional().nullable(),
});

const TEACHER_ONLY_AI_ACTIONS = new Set([
  'lesson_plan',
  'answer_key',
  'draft_assignment',
  'grading_rubric',
  'draft_announcement',
  'classroom_activities',
]);

async function getMembership(classroomId, userId) {
  const res = await query(
    'SELECT * FROM classroom_members WHERE classroom_id = $1 AND user_id = $2',
    [classroomId, userId]
  );
  return res.rows[0] || null;
}

function isStaffRole(role) {
  return role === 'owner' || role === 'admin';
}

export const listClassrooms = asyncHandler(async (req, res) => {
  const [myRes, allPublicRes, countsRes] = await Promise.all([
    query(
      `SELECT c.*, cm.role AS my_role, cm.is_muted,
              u.full_name AS owner_name, u.is_teacher AS owner_is_teacher
       FROM classrooms c
       JOIN classroom_members cm ON cm.classroom_id = c.id AND cm.user_id = $1
       JOIN users u ON u.id = c.owner_id
       ORDER BY c.is_archived ASC, c.created_at DESC`,
      [req.user.id]
    ),
    query(
      `SELECT c.*, u.full_name AS owner_name, u.is_teacher AS owner_is_teacher
       FROM classrooms c
       JOIN users u ON u.id = c.owner_id
       WHERE c.visibility = 'public' AND c.is_archived = FALSE
       ORDER BY c.created_at DESC
       LIMIT 30`
    ),
    query('SELECT classroom_id, COUNT(*)::int AS cnt FROM classroom_members GROUP BY classroom_id'),
  ]);

  const countMap = new Map(countsRes.rows.map((r) => [r.classroom_id, Number(r.cnt)]));
  const myIds = new Set(myRes.rows.map((c) => c.id));

  res.json({
    myClassrooms: myRes.rows.map((c) => ({ ...c, member_count: countMap.get(c.id) || 1 })),
    publicClassrooms: allPublicRes.rows
      .filter((c) => !myIds.has(c.id))
      .slice(0, 20)
      .map((c) => ({ ...c, member_count: countMap.get(c.id) || 1 })),
  });
});

export const createClassroom = asyncHandler(async (req, res) => {
  const data = req.validatedBody;
  const joinCode = generateJoinCode(8);

  const classroom = await withTransaction(async (client) => {
    const ins = await client.query(
      `INSERT INTO classrooms (
        owner_id, name, description, subject, course, branch, semester, cover_key, visibility, join_code, rules
      ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)
      RETURNING *`,
      [
        req.user.id,
        data.name,
        data.description,
        data.subject,
        data.course,
        data.branch,
        data.semester,
        data.coverKey || null,
        data.visibility,
        joinCode,
        data.rules,
      ]
    );
    const created = ins.rows[0];
    await client.query(
      `INSERT INTO classroom_members (classroom_id, user_id, role) VALUES ($1, $2, 'owner')`,
      [created.id, req.user.id]
    );
    return created;
  });

  res.status(201).json({ classroom: { ...classroom, my_role: 'owner', member_count: 1 } });
});

export const joinByCode = asyncHandler(async (req, res) => {
  const code = String(req.body?.joinCode || '').trim().toUpperCase();
  if (!code) throw badRequest('Join code is required');

  const classRes = await query('SELECT * FROM classrooms WHERE join_code = $1 AND is_archived = FALSE', [
    code,
  ]);
  if (classRes.rowCount === 0) throw notFound('No active classroom found with that join code');
  const classroom = classRes.rows[0];

  await query(
    `INSERT INTO classroom_members (classroom_id, user_id, role)
     VALUES ($1, $2, 'member')
     ON CONFLICT (classroom_id, user_id) DO NOTHING`,
    [classroom.id, req.user.id]
  );

  res.json({ joined: true, classroom });
});

export const requestOrJoinClassroom = asyncHandler(async (req, res) => {
  const { id } = req.params;
  const classRes = await query('SELECT * FROM classrooms WHERE id = $1 AND is_archived = FALSE', [id]);
  if (classRes.rowCount === 0) throw notFound('Classroom not found');
  const classroom = classRes.rows[0];

  const existing = await getMembership(id, req.user.id);
  if (existing) return res.json({ status: 'member', classroom });

  if (classroom.visibility === 'public') {
    await query(
      `INSERT INTO classroom_members (classroom_id, user_id, role) VALUES ($1, $2, 'member')`,
      [id, req.user.id]
    );
    return res.json({ status: 'joined', classroom });
  }

  await query(
    `INSERT INTO classroom_join_requests (classroom_id, user_id, status)
     VALUES ($1, $2, 'pending')
     ON CONFLICT (classroom_id, user_id) DO UPDATE SET status = 'pending', updated_at = NOW()`,
    [id, req.user.id]
  );

  await createNotification({
    userId: classroom.owner_id,
    actorId: req.user.id,
    type: 'classroom_request',
    title: `${req.user.fullName} requested to join ${classroom.name}`,
    link: `/classroom?id=${id}`,
    preferenceKey: 'classrooms',
  });

  return res.json({ status: 'requested' });
});

export const leaveClassroom = asyncHandler(async (req, res) => {
  const { id } = req.params;
  const mem = await getMembership(id, req.user.id);
  if (!mem) throw notFound('You are not a member of this classroom');
  if (mem.role === 'owner') {
    throw badRequest('Classroom owner cannot leave without transferring ownership or archiving');
  }
  await query('DELETE FROM classroom_members WHERE classroom_id = $1 AND user_id = $2', [
    id,
    req.user.id,
  ]);
  res.json({ left: true });
});

export const getClassroomDetail = asyncHandler(async (req, res) => {
  const { id } = req.params;
  const classRes = await query(
    `SELECT c.*, u.full_name AS owner_name, u.username AS owner_username, u.is_teacher AS owner_is_teacher
     FROM classrooms c
     JOIN users u ON u.id = c.owner_id
     WHERE c.id = $1`,
    [id]
  );
  if (classRes.rowCount === 0) throw notFound('Classroom not found');
  const classroom = classRes.rows[0];

  const membership = await getMembership(id, req.user.id);
  if (!membership) {
    if (classroom.visibility === 'private') {
      throw forbidden('You must be a member to view this private classroom', 'CLASSROOM_PRIVATE');
    }
    return res.json({
      classroom: { ...classroom, join_code: undefined },
      membership: null,
      announcements: [],
      materials: [],
      assignments: [],
      members: [],
      joinRequests: [],
    });
  }

  const staff = isStaffRole(membership.role);

  const [annRes, matRes, assnRes, memRes, reqRes] = await Promise.all([
    query(
      `SELECT a.*, u.full_name AS author_name, u.username AS author_username, u.is_teacher AS author_is_teacher
       FROM announcements a
       JOIN users u ON u.id = a.author_id
       WHERE a.classroom_id = $1
       ORDER BY a.is_pinned DESC, a.created_at DESC`,
      [id]
    ),
    query(
      `SELECT m.*, u.full_name AS uploader_name, u.is_teacher AS uploader_is_teacher
       FROM classroom_materials m
       JOIN users u ON u.id = m.uploader_id
       WHERE m.classroom_id = $1 AND ($2::boolean = TRUE OR m.is_teacher_only = FALSE)
       ORDER BY m.created_at DESC`,
      [id, staff]
    ),
    query(
      `SELECT a.*, s.id AS my_submission_id, s.status AS my_submission_status, s.submitted_at AS my_submitted_at,
              g.marks_obtained AS my_marks, g.feedback AS my_feedback
       FROM assignments a
       LEFT JOIN submissions s ON s.assignment_id = a.id AND s.student_id = $2
       LEFT JOIN grades g ON g.submission_id = s.id AND g.returned_to_student = TRUE
       WHERE a.classroom_id = $1
       ORDER BY a.created_at DESC`,
      [id, req.user.id]
    ),
    query(
      `SELECT cm.*, u.full_name, u.username, u.is_teacher, p.avatar_key, p.college, p.course
       FROM classroom_members cm
       JOIN users u ON u.id = cm.user_id
       LEFT JOIN user_profiles p ON p.user_id = u.id
       WHERE cm.classroom_id = $1
       ORDER BY CASE cm.role WHEN 'owner' THEN 1 WHEN 'admin' THEN 2 ELSE 3 END, cm.joined_at ASC`,
      [id]
    ),
    staff
      ? query(
          `SELECT r.*, u.full_name, u.username, p.college
           FROM classroom_join_requests r
           JOIN users u ON u.id = r.user_id
           LEFT JOIN user_profiles p ON p.user_id = u.id
           WHERE r.classroom_id = $1 AND r.status = 'pending'
           ORDER BY r.created_at ASC`,
          [id]
        )
      : Promise.resolve({ rows: [] }),
  ]);

  const sanitizedAssignments = assnRes.rows.map((a) => ({
    ...a,
    answer_key_attachments: staff ? a.answer_key_attachments : [],
  }));

  return res.json({
    classroom: {
      ...classroom,
      join_code: staff ? classroom.join_code : undefined,
    },
    membership,
    announcements: annRes.rows,
    materials: matRes.rows,
    assignments: sanitizedAssignments,
    members: memRes.rows,
    joinRequests: reqRes.rows,
  });
});

export const updateClassroom = asyncHandler(async (req, res) => {
  const { id } = req.params;
  const mem = await getMembership(id, req.user.id);
  if (!mem || !isStaffRole(mem.role)) {
    throw forbidden('Only classroom owners and admins can update classroom settings');
  }

  const data = req.validatedBody;
  const nextJoinCode = data.regenerateJoinCode ? generateJoinCode(8) : null;

  const updated = await query(
    `UPDATE classrooms
     SET name = COALESCE($1, name),
         description = COALESCE($2, description),
         subject = COALESCE($3, subject),
         course = COALESCE($4, course),
         branch = COALESCE($5, branch),
         semester = COALESCE($6, semester),
         visibility = COALESCE($7, visibility),
         rules = COALESCE($8, rules),
         only_admins_can_post = COALESCE($9, only_admins_can_post),
         is_archived = COALESCE($10, is_archived),
         join_code = COALESCE($11, join_code),
         updated_at = NOW()
     WHERE id = $12
     RETURNING *`,
    [
      data.name ?? null,
      data.description ?? null,
      data.subject ?? null,
      data.course ?? null,
      data.branch ?? null,
      data.semester ?? null,
      data.visibility ?? null,
      data.rules ?? null,
      data.onlyAdminsCanPost ?? null,
      data.isArchived ?? null,
      nextJoinCode,
      id,
    ]
  );

  res.json({ classroom: updated.rows[0] });
});

export const deleteClassroom = asyncHandler(async (req, res) => {
  const { id } = req.params;
  const existingRes = await query('SELECT * FROM classrooms WHERE id = $1', [id]);
  if (existingRes.rowCount === 0) throw notFound('Classroom not found');
  const classroom = existingRes.rows[0];

  if (classroom.owner_id !== req.user.id && !req.user.roles?.includes('platform_admin')) {
    throw forbidden('Only the classroom creator can delete this classroom');
  }

  const [materialsRes, assignmentsRes, submissionsRes] = await Promise.all([
    query('SELECT attachments FROM classroom_materials WHERE classroom_id = $1', [id]),
    query('SELECT attachments, answer_key_attachments FROM assignments WHERE classroom_id = $1', [id]),
    query(
      `SELECT s.attachments
       FROM submissions s
       JOIN assignments a ON a.id = s.assignment_id
       WHERE a.classroom_id = $1`,
      [id]
    ),
  ]);

  const fileKeys = [
    classroom.cover_key,
    ...extractAttachmentFileKeys(materialsRes.rows, ['attachments']),
    ...extractAttachmentFileKeys(assignmentsRes.rows, ['attachments', 'answer_key_attachments']),
    ...extractAttachmentFileKeys(submissionsRes.rows, ['attachments']),
  ];
  await cleanupStoredFiles(fileKeys);

  await query('DELETE FROM note_chunks WHERE classroom_id = $1', [id]);
  await query('DELETE FROM classrooms WHERE id = $1', [id]);
  res.json({ deleted: true, id });
});

export const inviteToClassroom = asyncHandler(async (req, res) => {
  const { id } = req.params;
  const mem = await getMembership(id, req.user.id);
  if (!mem || !isStaffRole(mem.role)) {
    throw forbidden('Only classroom owners and admins can invite or add members');
  }

  const identifier = String(req.body?.userIdOrUsername || '').trim();
  const isUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(identifier);
  const userRes = await query(
    isUuid
      ? 'SELECT id, full_name FROM users WHERE id = $1'
      : 'SELECT id, full_name FROM users WHERE LOWER(username) = $1',
    [isUuid ? identifier : identifier.toLowerCase()]
  );
  if (userRes.rowCount === 0) throw notFound('User not found');
  const target = userRes.rows[0];

  await query(
    `INSERT INTO classroom_members (classroom_id, user_id, role)
     VALUES ($1, $2, 'member')
     ON CONFLICT (classroom_id, user_id) DO NOTHING`,
    [id, target.id]
  );

  const classRes = await query('SELECT name FROM classrooms WHERE id = $1', [id]);
  await createNotification({
    userId: target.id,
    actorId: req.user.id,
    type: 'classroom_invite',
    title: `You were added to classroom "${classRes.rows[0]?.name || 'Classroom'}"`,
    link: `/classroom?id=${id}`,
    preferenceKey: 'classrooms',
  });

  res.json({ added: true, userId: target.id });
});

export const manageClassroomMember = asyncHandler(async (req, res) => {
  const { id, userId } = req.params;
  const { role, isMuted, remove } = req.body || {};

  const actor = await getMembership(id, req.user.id);
  if (!actor || !isStaffRole(actor.role)) {
    throw forbidden('Only classroom owners and admins can manage members');
  }

  const target = await getMembership(id, userId);
  if (!target) throw notFound('Classroom member not found');
  if (target.role === 'owner') {
    throw forbidden('Cannot modify or remove the classroom owner');
  }

  if (remove) {
    await query('DELETE FROM classroom_members WHERE classroom_id = $1 AND user_id = $2', [id, userId]);
    return res.json({ removed: true });
  }

  if (role && !['admin', 'member'].includes(role)) {
    throw badRequest('Invalid classroom role');
  }

  await query(
    `UPDATE classroom_members
     SET role = COALESCE($1, role),
         is_muted = COALESCE($2, is_muted)
     WHERE classroom_id = $3 AND user_id = $4`,
    [role ?? null, typeof isMuted === 'boolean' ? isMuted : null, id, userId]
  );

  return res.json({ updated: true });
});

export const reviewJoinRequest = asyncHandler(async (req, res) => {
  const { id, reqId } = req.params;
  const decision = req.body?.decision;
  if (!['approved', 'rejected'].includes(decision)) {
    throw badRequest('Decision must be approved or rejected');
  }

  const actor = await getMembership(id, req.user.id);
  if (!actor || !isStaffRole(actor.role)) {
    throw forbidden('Only classroom owners and admins can review join requests');
  }

  const reqRes = await query(
    'SELECT * FROM classroom_join_requests WHERE id = $1 AND classroom_id = $2',
    [reqId, id]
  );
  if (reqRes.rowCount === 0) throw notFound('Join request not found');
  const joinReq = reqRes.rows[0];

  await withTransaction(async (client) => {
    await client.query(
      `UPDATE classroom_join_requests SET status = $1, reviewed_by = $2, updated_at = NOW() WHERE id = $3`,
      [decision, req.user.id, reqId]
    );
    if (decision === 'approved') {
      await client.query(
        `INSERT INTO classroom_members (classroom_id, user_id, role)
         VALUES ($1, $2, 'member')
         ON CONFLICT (classroom_id, user_id) DO NOTHING`,
        [id, joinReq.user_id]
      );
    }
  });

  res.json({ decision });
});

export const postAnnouncement = asyncHandler(async (req, res) => {
  const { id } = req.params;
  const mem = await getMembership(id, req.user.id);
  if (!mem) throw forbidden('You are not a member of this classroom');
  if (mem.is_muted) throw forbidden('You are muted in this classroom');

  const classRes = await query('SELECT name, only_admins_can_post FROM classrooms WHERE id = $1', [id]);
  if (classRes.rows[0]?.only_admins_can_post && !isStaffRole(mem.role)) {
    throw forbidden('Only classroom owners and admins can post in this classroom');
  }

  const data = req.validatedBody;
  const inserted = await query(
    `INSERT INTO announcements (classroom_id, author_id, title, content, is_pinned)
     VALUES ($1, $2, $3, $4, $5)
     RETURNING *`,
    [id, req.user.id, data.title, data.content, isStaffRole(mem.role) ? data.isPinned : false]
  );

  const membersRes = await query(
    'SELECT user_id FROM classroom_members WHERE classroom_id = $1 AND user_id <> $2',
    [id, req.user.id]
  );
  for (const m of membersRes.rows) {
    await createNotification({
      userId: m.user_id,
      actorId: req.user.id,
      type: 'classroom_announcement',
      title: `New post in ${classRes.rows[0]?.name || 'Classroom'}`,
      body: data.title || data.content.slice(0, 100),
      link: `/classroom?id=${id}`,
      preferenceKey: 'classrooms',
    });
  }

  res.status(201).json({
    announcement: {
      ...inserted.rows[0],
      author_name: req.user.fullName,
      author_username: req.user.username,
      author_is_teacher: req.user.isTeacher,
    },
  });
});

export const deleteAnnouncement = asyncHandler(async (req, res) => {
  const { id, annId } = req.params;
  const mem = await getMembership(id, req.user.id);
  if (!mem) throw forbidden('Not a classroom member');

  const annRes = await query('SELECT * FROM announcements WHERE id = $1 AND classroom_id = $2', [
    annId,
    id,
  ]);
  if (annRes.rowCount === 0) throw notFound('Announcement not found');
  if (annRes.rows[0].author_id !== req.user.id && !isStaffRole(mem.role)) {
    throw forbidden('Only the author or classroom admins can delete this post');
  }

  await query('DELETE FROM announcements WHERE id = $1', [annId]);
  res.json({ deleted: true });
});

export const uploadClassroomMaterial = asyncHandler(async (req, res) => {
  const { id } = req.params;
  const mem = await getMembership(id, req.user.id);
  if (!mem) throw forbidden('You are not a member of this classroom');
  if (mem.is_muted) throw forbidden('You are muted in this classroom');

  const classRes = await query('SELECT only_admins_can_post FROM classrooms WHERE id = $1', [id]);
  if (classRes.rows[0]?.only_admins_can_post && !isStaffRole(mem.role)) {
    throw forbidden('Only classroom owners and admins can upload materials');
  }

  const data = req.validatedBody;
  if (data.isTeacherOnly && !isStaffRole(mem.role)) {
    throw forbidden('Only classroom owners and admins can upload teacher-only materials');
  }

  const inserted = await query(
    `INSERT INTO classroom_materials (
      classroom_id, uploader_id, title, description, material_type, external_url, attachments, is_teacher_only
    ) VALUES ($1, $2, $3, $4, $5, $6, $7::jsonb, $8)
    RETURNING *`,
    [
      id,
      req.user.id,
      data.title,
      data.description,
      data.materialType,
      data.externalUrl,
      JSON.stringify(data.attachments || []),
      data.isTeacherOnly,
    ]
  );

  const material = inserted.rows[0];
  const textToIndex = data.rawTextForAi || [data.title, data.description].filter(Boolean).join('\n');
  if (textToIndex.trim()) {
    await indexDocumentChunks({
      ownerId: req.user.id,
      sourceType: 'classroom_material',
      sourceId: material.id,
      classroomId: id,
      isTeacherOnly: data.isTeacherOnly,
      text: textToIndex,
      sectionTitle: data.title,
    });
  }

  res.status(201).json({ material });
});

export const createAssignment = asyncHandler(async (req, res) => {
  const { id } = req.params;
  const mem = await getMembership(id, req.user.id);
  if (!mem || !isStaffRole(mem.role)) {
    throw forbidden('Only classroom owners and admins can create assignments');
  }

  const data = req.validatedBody;
  const inserted = await query(
    `INSERT INTO assignments (
      classroom_id, creator_id, title, instructions, attachments, answer_key_attachments, due_date, max_marks
    ) VALUES ($1, $2, $3, $4, $5::jsonb, $6::jsonb, $7, $8)
    RETURNING *`,
    [
      id,
      req.user.id,
      data.title,
      data.instructions,
      JSON.stringify(data.attachments || []),
      JSON.stringify(data.answerKeyAttachments || []),
      data.dueDate ? new Date(data.dueDate) : null,
      data.maxMarks,
    ]
  );

  const membersRes = await query(
    'SELECT user_id FROM classroom_members WHERE classroom_id = $1 AND user_id <> $2',
    [id, req.user.id]
  );
  for (const m of membersRes.rows) {
    await createNotification({
      userId: m.user_id,
      actorId: req.user.id,
      type: 'assignment_created',
      title: `New assignment: ${data.title}`,
      body: data.dueDate ? `Due: ${new Date(data.dueDate).toLocaleDateString()}` : '',
      link: `/classroom?id=${id}`,
      preferenceKey: 'assignments',
    });
  }

  res.status(201).json({ assignment: inserted.rows[0] });
});

export const listAssignments = asyncHandler(async (req, res) => {
  const { id } = req.params;
  const mem = await getMembership(id, req.user.id);
  if (!mem) throw forbidden('Not a member of this classroom');

  const staff = isStaffRole(mem.role);
  const rows = await query(
    `SELECT a.*, s.id AS my_submission_id, s.status AS my_submission_status, s.submitted_at AS my_submitted_at,
            g.marks_obtained AS my_marks, g.feedback AS my_feedback
     FROM assignments a
     LEFT JOIN submissions s ON s.assignment_id = a.id AND s.student_id = $2
     LEFT JOIN grades g ON g.submission_id = s.id AND g.returned_to_student = TRUE
     WHERE a.classroom_id = $1
     ORDER BY a.created_at DESC`,
    [id, req.user.id]
  );

  res.json({
    assignments: rows.rows.map((a) => ({
      ...a,
      answer_key_attachments: staff ? a.answer_key_attachments : [],
    })),
  });
});

export const submitAssignment = asyncHandler(async (req, res) => {
  const { id } = req.params;
  const assnRes = await query('SELECT * FROM assignments WHERE id = $1', [id]);
  if (assnRes.rowCount === 0) throw notFound('Assignment not found');
  const assignment = assnRes.rows[0];

  const mem = await getMembership(assignment.classroom_id, req.user.id);
  if (!mem) throw forbidden('You must be a member of this classroom to submit');

  const data = req.validatedBody;
  const isLate = assignment.due_date && new Date() > new Date(assignment.due_date);
  const status = isLate ? 'late' : 'submitted';

  const saved = await query(
    `INSERT INTO submissions (assignment_id, student_id, notes, attachments, status, submitted_at)
     VALUES ($1, $2, $3, $4::jsonb, $5, NOW())
     ON CONFLICT (assignment_id, student_id)
     DO UPDATE SET notes = EXCLUDED.notes, attachments = EXCLUDED.attachments, status = EXCLUDED.status, submitted_at = NOW(), updated_at = NOW()
     RETURNING *`,
    [id, req.user.id, data.notes, JSON.stringify(data.attachments), status]
  );

  await createNotification({
    userId: assignment.creator_id,
    actorId: req.user.id,
    type: 'assignment_submitted',
    title: `${req.user.fullName} submitted "${assignment.title}"`,
    link: `/classroom?id=${assignment.classroom_id}`,
    preferenceKey: 'assignments',
  });

  res.status(201).json({ submission: saved.rows[0] });
});

export const listSubmissions = asyncHandler(async (req, res) => {
  const { id } = req.params;
  const assnRes = await query('SELECT * FROM assignments WHERE id = $1', [id]);
  if (assnRes.rowCount === 0) throw notFound('Assignment not found');
  const assignment = assnRes.rows[0];

  const mem = await getMembership(assignment.classroom_id, req.user.id);
  if (!mem) throw forbidden('Not a member of this classroom');

  if (isStaffRole(mem.role)) {
    const rows = await query(
      `SELECT s.*, u.full_name AS student_name, u.username AS student_username, p.avatar_key,
              g.marks_obtained, g.feedback, g.graded_at, g.returned_to_student
       FROM submissions s
       JOIN users u ON u.id = s.student_id
       LEFT JOIN user_profiles p ON p.user_id = u.id
       LEFT JOIN grades g ON g.submission_id = s.id
       WHERE s.assignment_id = $1
       ORDER BY s.submitted_at DESC`,
      [id]
    );
    return res.json({ submissions: rows.rows });
  }

  const own = await query(
    `SELECT s.*, g.marks_obtained, g.feedback, g.graded_at, g.returned_to_student
     FROM submissions s
     LEFT JOIN grades g ON g.submission_id = s.id AND g.returned_to_student = TRUE
     WHERE s.assignment_id = $1 AND s.student_id = $2`,
    [id, req.user.id]
  );
  return res.json({ submissions: own.rows });
});

export const gradeSubmission = asyncHandler(async (req, res) => {
  const { id } = req.params;
  const subRes = await query(
    `SELECT s.*, a.classroom_id, a.max_marks, a.title AS assignment_title
     FROM submissions s
     JOIN assignments a ON a.id = s.assignment_id
     WHERE s.id = $1`,
    [id]
  );
  if (subRes.rowCount === 0) throw notFound('Submission not found');
  const sub = subRes.rows[0];

  const mem = await getMembership(sub.classroom_id, req.user.id);
  if (!mem || !isStaffRole(mem.role)) {
    throw forbidden('Only classroom owners and admins can grade submissions');
  }

  const { marksObtained, feedback, status } = req.validatedBody;
  if (marksObtained > sub.max_marks) {
    throw badRequest(`Marks cannot exceed maximum marks (${sub.max_marks})`);
  }

  const grade = await withTransaction(async (client) => {
    const g = await client.query(
      `INSERT INTO grades (submission_id, grader_id, marks_obtained, feedback, returned_to_student)
       VALUES ($1, $2, $3, $4, $5)
       ON CONFLICT (submission_id)
       DO UPDATE SET grader_id = EXCLUDED.grader_id, marks_obtained = EXCLUDED.marks_obtained,
                     feedback = EXCLUDED.feedback, returned_to_student = EXCLUDED.returned_to_student,
                     graded_at = NOW(), updated_at = NOW()
       RETURNING *`,
      [id, req.user.id, marksObtained, feedback, status === 'returned']
    );
    await client.query('UPDATE submissions SET status = $1, updated_at = NOW() WHERE id = $2', [
      status,
      id,
    ]);
    return g.rows[0];
  });

  await createNotification({
    userId: sub.student_id,
    actorId: req.user.id,
    type: 'assignment_graded',
    title: `Assignment "${sub.assignment_title}" evaluated: ${marksObtained}/${sub.max_marks}`,
    body: feedback.slice(0, 120),
    link: `/classroom?id=${sub.classroom_id}`,
    preferenceKey: 'assignments',
  });

  res.json({ grade, status });
});

export const runClassroomAI = asyncHandler(async (req, res) => {
  const { id } = req.params;
  const mem = await getMembership(id, req.user.id);
  if (!mem) throw forbidden('You must be a classroom member to use the Classroom AI Assistant');

  const { actionType, prompt, mode, providerId, model } = req.validatedBody;
  const staff = isStaffRole(mem.role);

  if (TEACHER_ONLY_AI_ACTIONS.has(actionType) && !staff) {
    throw forbidden(
      'Teacher preparation AI tools (lesson plans, answer keys, rubrics) are restricted to classroom owners and admins',
      'TEACHER_AI_TOOL_RESTRICTED'
    );
  }

  const actionGuide = detectClassroomActionRules(actionType);
  const extraInstructions = [
    staff
      ? `Action: ${actionType}. Generate a clear draft for teacher review before publishing to students.`
      : `Action: ${actionType}. Help the student study using only authorized student-visible classroom materials.`,
    actionGuide,
  ]
    .filter(Boolean)
    .join('\n');

  const result = await runRAGQuery({
    userId: req.user.id,
    prompt: `[${actionType.replace(/_/g, ' ').toUpperCase()}] ${prompt}`,
    mode,
    providerId,
    model,
    classroomId: id,
    includeTeacherOnly: staff,
    feature: `classroom_${actionType}`,
    extraSystemInstructions: extraInstructions,
  });

  await query(
    `INSERT INTO classroom_ai_history (classroom_id, user_id, action_type, prompt, response, citations, model)
     VALUES ($1, $2, $3, $4, $5, $6::jsonb, $7)`,
    [id, req.user.id, actionType, prompt, result.text, JSON.stringify(result.citations || []), result.model]
  );

  res.json({
    ...result,
    requiresTeacherReview: TEACHER_ONLY_AI_ACTIONS.has(actionType),
  });
});

export const getClassroomAIHistory = asyncHandler(async (req, res) => {
  const { id } = req.params;
  const mem = await getMembership(id, req.user.id);
  if (!mem) throw forbidden('Not a member of this classroom');

  const rows = await query(
    `SELECT * FROM classroom_ai_history
     WHERE classroom_id = $1 AND user_id = $2
     ORDER BY created_at DESC
     LIMIT 25`,
    [id, req.user.id]
  );
  res.json({ history: rows.rows });
});
