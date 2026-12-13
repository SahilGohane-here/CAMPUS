import React, { useEffect, useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import {
  BookOpen,
  CheckCircle2,
  ClipboardList,
  Copy,
  FileText,
  GraduationCap,
  KeyRound,
  Lock,
  MessageSquare,
  Pin,
  Plus,
  Send,
  Settings,
  Shield,
  Sparkles,
  Trash2,
  Upload,
  Users,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext.jsx';
import { apiRequest, getSignedFileUrl, uploadFile } from '../services/api.js';
import { Avatar } from '../components/common/Avatar.jsx';
import { TeacherBadge } from '../components/common/TeacherBadge.jsx';
import { PdfViewerModal } from '../components/documents/PdfViewerModal.jsx';
import { DocPreviewModal } from '../components/documents/DocPreviewModal.jsx';
import { AIMarkdown } from '../components/ai/AIMarkdown.jsx';
import { formatRelativeTime, triggerBrowserDownload } from '../utils/formatters.js';

export function ClassroomPage() {
  const { user } = useAuth();
  const location = useLocation();
  const navigate = useNavigate();
  const params = new URLSearchParams(location.search);

  const [section, setSection] = useState(
    params.get('community') || params.get('section') === 'communities' ? 'communities' : 'classrooms'
  );

  // Classrooms state
  const [myClassrooms, setMyClassrooms] = useState([]);
  const [publicClassrooms, setPublicClassrooms] = useState([]);
  const [selectedClassroomId, setSelectedClassroomId] = useState(params.get('id') || null);
  const [classroomDetail, setClassroomDetail] = useState(null);
  const [classTab, setClassTab] = useState('stream');
  const [joinCodeInput, setJoinCodeInput] = useState('');
  const [createClassOpen, setCreateClassOpen] = useState(false);
  const [newClass, setNewClass] = useState({
    name: '',
    description: '',
    subject: '',
    course: user?.course || '',
    branch: user?.branch || '',
    semester: user?.semester || '',
    visibility: 'private',
    rules: '',
  });

  // Classroom Stream / Material / Assignment forms
  const [annForm, setAnnForm] = useState({ title: '', content: '' });
  const [matOpen, setMatOpen] = useState(false);
  const [matForm, setMatForm] = useState({
    title: '',
    description: '',
    materialType: 'pdf',
    externalUrl: '',
    isTeacherOnly: false,
    rawTextForAi: '',
  });
  const [matFiles, setMatFiles] = useState([]);
  const [matUploading, setMatUploading] = useState(false);
  const [matUploadProgress, setMatUploadProgress] = useState(null);
  const [matError, setMatError] = useState('');
  const [assnOpen, setAssnOpen] = useState(false);
  const [assnForm, setAssnForm] = useState({ title: '', instructions: '', dueDate: '', maxMarks: 100 });
  const [submitModalAssn, setSubmitModalAssn] = useState(null);
  const [submitNotes, setSubmitNotes] = useState('');
  const [submitFiles, setSubmitFiles] = useState([]);
  const [submitUploading, setSubmitUploading] = useState(false);
  const [submitUploadProgress, setSubmitUploadProgress] = useState(null);
  const [submitError, setSubmitError] = useState('');
  const [gradingAssn, setGradingAssn] = useState(null);
  const [submissionsList, setSubmissionsList] = useState([]);
  const [gradeInputs, setGradeInputs] = useState({});
  const [inviteUsername, setInviteUsername] = useState('');

  // Classroom AI Assistant
  const [aiOpen, setAiOpen] = useState(false);
  const [aiAction, setAiAction] = useState('ask_notes');
  const [aiPrompt, setAiPrompt] = useState('');
  const [aiProviders, setAiProviders] = useState([]);
  const [aiResponse, setAiResponse] = useState(null);
  const [aiLoading, setAiLoading] = useState(false);

  // Classroom & Community Admin Settings Forms
  const [classSettingsForm, setClassSettingsForm] = useState({
    name: '',
    subject: '',
    course: '',
    branch: '',
    description: '',
    rules: '',
    visibility: 'private',
    onlyAdminsCanPost: false,
    isArchived: false,
  });
  const [comSettingsForm, setComSettingsForm] = useState({
    name: '',
    category: '',
    description: '',
    rules: '',
    visibility: 'public',
    onlyStaffCanPost: false,
  });

  // Communities state
  const [myCommunities, setMyCommunities] = useState([]);
  const [discoverCommunities, setDiscoverCommunities] = useState([]);
  const [selectedCommunityId, setSelectedCommunityId] = useState(params.get('community') || null);
  const [communityDetail, setCommunityDetail] = useState(null);
  const [comTab, setComTab] = useState('feed');
  const [createComOpen, setCreateComOpen] = useState(false);
  const [newCom, setNewCom] = useState({
    name: '',
    description: '',
    category: 'Python Programming',
    visibility: 'public',
    rules: '',
  });
  const [comPostForm, setComPostForm] = useState({ title: '', content: '', postKind: 'post' });
  const [comMsgInput, setComMsgInput] = useState('');

  // Preview modals & feedback
  const [pdfPreview, setPdfPreview] = useState(null);
  const [docPreview, setDocPreview] = useState(null);
  const [statusMsg, setStatusMsg] = useState('');
  const [deleteTarget, setDeleteTarget] = useState(null);
  const [deletingTarget, setDeletingTarget] = useState(false);

  const showToast = (msg) => {
    setStatusMsg(msg);
    setTimeout(() => setStatusMsg(''), 3000);
  };

  const loadClassrooms = async () => {
    const res = await apiRequest('/classrooms');
    setMyClassrooms(res.myClassrooms || []);
    setPublicClassrooms(res.publicClassrooms || []);
  };

  const loadClassroomDetail = async (id) => {
    if (!id) return;
    const res = await apiRequest(`/classrooms/${id}`);
    setClassroomDetail(res);
    if (res?.classroom) {
      setClassSettingsForm({
        name: res.classroom.name || '',
        subject: res.classroom.subject || '',
        course: res.classroom.course || '',
        branch: res.classroom.branch || '',
        description: res.classroom.description || '',
        rules: res.classroom.rules || '',
        visibility: res.classroom.visibility || 'private',
        onlyAdminsCanPost: Boolean(res.classroom.only_admins_can_post),
        isArchived: Boolean(res.classroom.is_archived),
      });
    }
  };

  const loadCommunities = async () => {
    const res = await apiRequest('/communities');
    setMyCommunities(res.myCommunities || []);
    setDiscoverCommunities(res.discoverCommunities || []);
  };

  const loadCommunityDetail = async (id) => {
    if (!id) return;
    const res = await apiRequest(`/communities/${id}`);
    setCommunityDetail(res);
    if (res?.community) {
      setComSettingsForm({
        name: res.community.name || '',
        category: res.community.category || '',
        description: res.community.description || '',
        rules: res.community.rules || '',
        visibility: res.community.visibility || 'public',
        onlyStaffCanPost: Boolean(res.community.only_staff_can_post),
      });
    }
  };

  useEffect(() => {
    loadClassrooms();
    loadCommunities();
    apiRequest('/ai/providers')
      .then((r) => setAiProviders((r.providers || []).filter((p) => p.isEnabled)))
      .catch(() => {});
  }, []);

  useEffect(() => {
    if (selectedClassroomId) loadClassroomDetail(selectedClassroomId);
  }, [selectedClassroomId]);

  useEffect(() => {
    if (selectedCommunityId) loadCommunityDetail(selectedCommunityId);
  }, [selectedCommunityId]);

  const handleCreateClassroom = async (e) => {
    e.preventDefault();
    const res = await apiRequest('/classrooms', { method: 'POST', body: newClass });
    setCreateClassOpen(false);
    setNewClass({ name: '', description: '', subject: '', course: '', branch: '', semester: '', visibility: 'private', rules: '' });
    await loadClassrooms();
    setSelectedClassroomId(res.classroom.id);
  };

  const handleJoinByCode = async (e) => {
    e.preventDefault();
    try {
      const res = await apiRequest('/classrooms/join', {
        method: 'POST',
        body: { joinCode: joinCodeInput.trim() },
      });
      setJoinCodeInput('');
      await loadClassrooms();
      setSelectedClassroomId(res.classroom.id);
      showToast(`Joined ${res.classroom.name}`);
    } catch (err) {
      showToast(err.message);
    }
  };

  const handlePostAnnouncement = async (e) => {
    e.preventDefault();
    if (!annForm.content.trim()) return;
    await apiRequest(`/classrooms/${selectedClassroomId}/announcements`, {
      method: 'POST',
      body: annForm,
    });
    setAnnForm({ title: '', content: '' });
    loadClassroomDetail(selectedClassroomId);
  };

  const handleUploadMaterial = async (e) => {
    e.preventDefault();
    if (matUploading) return;
    setMatUploading(true);
    setMatError('');
    setMatUploadProgress(null);
    try {
      const attachments = [];
      for (let i = 0; i < matFiles.length; i += 1) {
        const file = matFiles[i];
        setMatUploadProgress({ fileName: file.name, percent: 0, current: i + 1, total: matFiles.length });
        const uploaded = await uploadFile(file, {
          category: 'classroom-materials',
          visibility: 'private',
          scopeType: 'classroom',
          scopeId: selectedClassroomId,
          indexForAi: true,
          onProgress: (percent) =>
            setMatUploadProgress({ fileName: file.name, percent, current: i + 1, total: matFiles.length }),
        });
        attachments.push(uploaded);
      }
      await apiRequest(`/classrooms/${selectedClassroomId}/materials`, {
        method: 'POST',
        body: { ...matForm, attachments },
      });
      setMatOpen(false);
      setMatForm({ title: '', description: '', materialType: 'pdf', externalUrl: '', isTeacherOnly: false, rawTextForAi: '' });
      setMatFiles([]);
      loadClassroomDetail(selectedClassroomId);
      showToast('Material added to classroom');
    } catch (err) {
      setMatError(err.message || 'Failed to upload classroom material');
    } finally {
      setMatUploading(false);
      setMatUploadProgress(null);
    }
  };

  const handleCreateAssignment = async (e) => {
    e.preventDefault();
    await apiRequest(`/classrooms/${selectedClassroomId}/assignments`, {
      method: 'POST',
      body: {
        ...assnForm,
        maxMarks: Number(assnForm.maxMarks) || 100,
        dueDate: assnForm.dueDate ? new Date(assnForm.dueDate).toISOString() : null,
      },
    });
    setAssnOpen(false);
    setAssnForm({ title: '', instructions: '', dueDate: '', maxMarks: 100 });
    loadClassroomDetail(selectedClassroomId);
    showToast('Assignment published');
  };

  const handleSubmitAssignment = async (e) => {
    e.preventDefault();
    if (submitUploading) return;
    setSubmitUploading(true);
    setSubmitError('');
    setSubmitUploadProgress(null);
    try {
      const attachments = [];
      for (let i = 0; i < submitFiles.length; i += 1) {
        const file = submitFiles[i];
        setSubmitUploadProgress({ fileName: file.name, percent: 0, current: i + 1, total: submitFiles.length });
        const uploaded = await uploadFile(file, {
          category: 'assignment-submissions',
          visibility: 'private',
          scopeType: 'classroom',
          scopeId: selectedClassroomId,
          onProgress: (percent) =>
            setSubmitUploadProgress({ fileName: file.name, percent, current: i + 1, total: submitFiles.length }),
        });
        attachments.push(uploaded);
      }
      await apiRequest(`/assignments/${submitModalAssn.id}/submit`, {
        method: 'POST',
        body: { notes: submitNotes, attachments },
      });
      setSubmitModalAssn(null);
      setSubmitNotes('');
      setSubmitFiles([]);
      loadClassroomDetail(selectedClassroomId);
      showToast('Assignment submitted');
    } catch (err) {
      setSubmitError(err.message || 'Failed to submit assignment');
    } finally {
      setSubmitUploading(false);
      setSubmitUploadProgress(null);
    }
  };

  const openSubmissionsForGrading = async (assn) => {
    setGradingAssn(assn);
    const res = await apiRequest(`/assignments/${assn.id}/submissions`);
    setSubmissionsList(res.submissions || []);
  };

  const handleGrade = async (subId) => {
    const input = gradeInputs[subId] || {};
    await apiRequest(`/submissions/${subId}/grade`, {
      method: 'PATCH',
      body: {
        marksObtained: Number(input.marks || 0),
        feedback: input.feedback || '',
        status: 'returned',
      },
    });
    openSubmissionsForGrading(gradingAssn);
    loadClassroomDetail(selectedClassroomId);
    showToast('Grade returned to student');
  };

  const handleRunClassroomAI = async (e) => {
    e.preventDefault();
    if (!aiPrompt.trim()) return;
    setAiLoading(true);
    setAiResponse(null);
    try {
      const res = await apiRequest(`/classrooms/${selectedClassroomId}/ai`, {
        method: 'POST',
        body: { actionType: aiAction, prompt: aiPrompt, mode: 'auto' },
      });
      setAiResponse(res);
    } catch (err) {
      setAiResponse({ error: err.message });
    } finally {
      setAiLoading(false);
    }
  };

  const handleCreateCommunity = async (e) => {
    e.preventDefault();
    const res = await apiRequest('/communities', { method: 'POST', body: newCom });
    setCreateComOpen(false);
    setNewCom({ name: '', description: '', category: 'Python Programming', visibility: 'public', rules: '' });
    await loadCommunities();
    setSelectedCommunityId(res.community.id);
  };

  const handleCommunityPost = async (e) => {
    e.preventDefault();
    if (!comPostForm.content.trim()) return;
    await apiRequest(`/communities/${selectedCommunityId}/posts`, {
      method: 'POST',
      body: comPostForm,
    });
    setComPostForm({ title: '', content: '', postKind: 'post' });
    loadCommunityDetail(selectedCommunityId);
  };

  const handleCommunityMsg = async (e) => {
    e.preventDefault();
    if (!comMsgInput.trim()) return;
    await apiRequest(`/communities/${selectedCommunityId}/messages`, {
      method: 'POST',
      body: { content: comMsgInput.trim() },
    });
    setComMsgInput('');
    loadCommunityDetail(selectedCommunityId);
  };

  const handleSaveClassroomSettings = async (e) => {
    e.preventDefault();
    await apiRequest(`/classrooms/${selectedClassroomId}`, {
      method: 'PATCH',
      body: classSettingsForm,
    });
    await loadClassrooms();
    await loadClassroomDetail(selectedClassroomId);
    showToast('Classroom settings updated');
  };

  const handleSaveCommunitySettings = async (e) => {
    e.preventDefault();
    await apiRequest(`/communities/${selectedCommunityId}`, {
      method: 'PATCH',
      body: comSettingsForm,
    });
    await loadCommunities();
    await loadCommunityDetail(selectedCommunityId);
    showToast('Community settings updated');
  };

  const handleConfirmDelete = async () => {
    if (!deleteTarget) return;
    setDeletingTarget(true);
    try {
      if (deleteTarget.type === 'classroom') {
        await apiRequest(`/classrooms/${deleteTarget.id}`, { method: 'DELETE' });
        if (selectedClassroomId === deleteTarget.id) {
          setSelectedClassroomId(null);
          setClassroomDetail(null);
          setClassTab('stream');
          if (params.get('id') === deleteTarget.id) {
            navigate('/classroom', { replace: true });
          }
        }
        await loadClassrooms();
        showToast('Classroom deleted');
      } else {
        await apiRequest(`/communities/${deleteTarget.id}`, { method: 'DELETE' });
        if (selectedCommunityId === deleteTarget.id) {
          setSelectedCommunityId(null);
          setCommunityDetail(null);
          setComTab('feed');
          if (params.get('community') === deleteTarget.id) {
            navigate('/classroom?section=communities', { replace: true });
          }
        }
        await loadCommunities();
        showToast('Community deleted');
      }
      setDeleteTarget(null);
    } catch (err) {
      showToast(err.message);
    } finally {
      setDeletingTarget(false);
    }
  };

  const handleDownloadMaterial = async (material, att, openInAi = false) => {
    try {
      const savedRes = await apiRequest('/profile/downloads', {
        method: 'POST',
        body: {
          sourceKind: 'classroom_material',
          sourceId: material.id,
          classroomId: selectedClassroomId,
          title: material.title || att.fileName,
          fileKey: att.fileKey,
          fileName: att.fileName,
          mimeType: att.mimeType || 'application/pdf',
          mediaType: att.mediaType || 'pdf',
          fileSize: att.fileSize || 0,
          subject: classroomDetail?.classroom?.subject || '',
          fallbackText: material.description || '',
        },
      });
      if (openInAi) {
        const sid = savedRes.download?.id;
        navigate(sid ? `/chat?tab=ai&sourceId=${sid}` : '/chat?tab=ai');
        return;
      }
      try {
        const res = await getSignedFileUrl(att.fileKey, { download: true });
        triggerBrowserDownload(res.url, att.fileName);
        showToast('Downloaded & saved to Profile for AI analysis');
      } catch {
        showToast('Saved to your Downloaded PDFs & Notes for AI analysis');
      }
    } catch (err) {
      showToast(err.message);
    }
  };

  const isClassStaff =
    classroomDetail?.membership?.role === 'owner' || classroomDetail?.membership?.role === 'admin';
  const isClassOwner =
    classroomDetail?.classroom?.owner_id === user?.id ||
    classroomDetail?.membership?.role === 'owner' ||
    user?.roles?.includes('platform_admin');
  const isComStaff =
    communityDetail?.membership &&
    ['owner', 'admin', 'moderator'].includes(communityDetail.membership.role);
  const isComAdmin =
    communityDetail?.membership &&
    ['owner', 'admin'].includes(communityDetail.membership.role);
  const isComOwner =
    communityDetail?.community?.owner_id === user?.id ||
    communityDetail?.membership?.role === 'owner' ||
    user?.roles?.includes('platform_admin');

  return (
    <div className="max-w-6xl mx-auto px-3 sm:px-4 py-4 space-y-4">
      {/* Top Area Switcher: My Classrooms vs Communities */}
      <div className="campus-card p-3 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <button
            onClick={() => setSection('classrooms')}
            className={`px-4 py-2 rounded-full text-[14px] font-semibold flex items-center gap-1.5 ${
              section === 'classrooms'
                ? 'bg-[#1877F2] text-white'
                : 'bg-[var(--bg-input)] text-[var(--text-secondary)]'
            }`}
          >
            <GraduationCap className="w-4 h-4" /> My Classrooms
          </button>
          <button
            onClick={() => setSection('communities')}
            className={`px-4 py-2 rounded-full text-[14px] font-semibold flex items-center gap-1.5 ${
              section === 'communities'
                ? 'bg-[#1877F2] text-white'
                : 'bg-[var(--bg-input)] text-[var(--text-secondary)]'
            }`}
          >
            <Users className="w-4 h-4" /> Communities
          </button>
        </div>

        {section === 'classrooms' ? (
          <div className="flex flex-wrap items-center gap-2">
            <form onSubmit={handleJoinByCode} className="flex items-center gap-1.5">
              <input
                type="text"
                value={joinCodeInput}
                onChange={(e) => setJoinCodeInput(e.target.value)}
                placeholder="Enter join code"
                className="campus-input rounded-md px-3 py-1.5 text-[13px] w-36 uppercase"
              />
              <button type="submit" className="campus-btn-secondary px-3 py-1.5 text-[13px]">
                Join
              </button>
            </form>
            <button
              onClick={() => setCreateClassOpen(true)}
              className="campus-btn-primary px-3.5 py-1.5 text-[13px] flex items-center gap-1"
            >
              <Plus className="w-4 h-4" /> Create Classroom
            </button>
          </div>
        ) : (
          <button
            onClick={() => setCreateComOpen(true)}
            className="campus-btn-primary px-3.5 py-1.5 text-[13px] flex items-center gap-1"
          >
            <Plus className="w-4 h-4" /> Create Community
          </button>
        )}
      </div>

      {statusMsg && (
        <div className="rounded-lg bg-[#E7F3FF] dark:bg-[#263951] text-[#1877F2] px-4 py-2 text-[14px] font-semibold">
          {statusMsg}
        </div>
      )}

      {/* ==================== CLASSROOMS SECTION ==================== */}
      {section === 'classrooms' && (
        <div className="grid grid-cols-1 lg:grid-cols-[290px_1fr] gap-4">
          {/* Left Sidebar: My + Public Classrooms */}
          <aside className="space-y-4">
            <div className="campus-card p-3 space-y-2">
              <h2 className="font-bold text-[15px] px-1">Enrolled Classrooms</h2>
              {myClassrooms.length === 0 ? (
                <p className="text-[13px] text-[var(--text-secondary)] px-1">
                  Join via code or create your own classroom.
                </p>
              ) : (
                myClassrooms.map((c) => {
                  const canDelete =
                    c.owner_id === user?.id ||
                    c.my_role === 'owner' ||
                    user?.roles?.includes('platform_admin');
                  return (
                    <div
                      key={c.id}
                      className={`flex items-center gap-1 rounded-lg transition-colors ${
                        selectedClassroomId === c.id
                          ? 'bg-[#E7F3FF] dark:bg-[#263951] text-[#1877F2]'
                          : 'hover:bg-[var(--bg-input)]'
                      }`}
                    >
                      <button
                        onClick={() => setSelectedClassroomId(c.id)}
                        className="flex-1 min-w-0 text-left p-2.5"
                      >
                        <p className="font-semibold text-[14px] truncate">{c.name}</p>
                        <p className="text-[12px] text-[var(--text-secondary)] truncate">
                          {c.subject || 'General'} • {c.my_role} • {c.member_count} members
                        </p>
                      </button>
                      {canDelete && (
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            setDeleteTarget({ type: 'classroom', id: c.id, name: c.name });
                          }}
                          title="Delete created classroom"
                          className="p-2 mr-1 rounded-md text-[#FA383E] hover:bg-[#FA383E]/10"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      )}
                    </div>
                  );
                })
              )}
            </div>

            {publicClassrooms.length > 0 && (
              <div className="campus-card p-3 space-y-2">
                <h2 className="font-bold text-[15px] px-1">Discover Public Classrooms</h2>
                {publicClassrooms.map((c) => (
                  <div key={c.id} className="p-2 rounded-lg border campus-divider space-y-1.5">
                    <p className="font-semibold text-[13px]">{c.name}</p>
                    <p className="text-[11px] text-[var(--text-secondary)]">{c.subject}</p>
                    <button
                      onClick={async () => {
                        await apiRequest(`/classrooms/${c.id}/join`, { method: 'POST' });
                        await loadClassrooms();
                        setSelectedClassroomId(c.id);
                      }}
                      className="campus-btn-secondary w-full py-1 text-[12px]"
                    >
                      Join Classroom
                    </button>
                  </div>
                ))}
              </div>
            )}
          </aside>

          {/* Main Classroom Workspace */}
          <div className="space-y-4">
            {!classroomDetail ? (
              <div className="campus-card p-10 text-center space-y-2">
                <GraduationCap className="w-10 h-10 text-[#1877F2] mx-auto" />
                <h3 className="text-[18px] font-bold">Select or Create a Classroom</h3>
                <p className="text-[14px] text-[var(--text-secondary)]">
                  Manage streams, share materials, submit assignments, and study with Classroom AI.
                </p>
              </div>
            ) : (
              <>
                {/* Facebook Groups-style Header */}
                <div className="campus-card overflow-hidden">
                  <div className="bg-gradient-to-r from-[#1877F2] to-[#166FE5] text-white p-5 sm:p-6">
                    <div className="flex flex-wrap items-start justify-between gap-3">
                      <div>
                        <h2 className="text-[22px] font-bold">{classroomDetail.classroom.name}</h2>
                        <p className="text-[14px] text-white/85">
                          {[
                            classroomDetail.classroom.subject,
                            classroomDetail.classroom.course,
                            classroomDetail.classroom.semester ? `Sem ${classroomDetail.classroom.semester}` : null,
                          ]
                            .filter(Boolean)
                            .join(' • ')}
                        </p>
                      </div>
                      <div className="flex items-center gap-2">
                        {isClassStaff && classroomDetail.classroom.join_code && (
                          <button
                            onClick={() => {
                              navigator.clipboard.writeText(classroomDetail.classroom.join_code);
                              showToast(`Copied code ${classroomDetail.classroom.join_code}`);
                            }}
                            className="bg-white/20 hover:bg-white/30 px-3 py-1.5 rounded-md text-[13px] font-semibold flex items-center gap-1.5"
                          >
                            <Copy className="w-3.5 h-3.5" /> Code: {classroomDetail.classroom.join_code}
                          </button>
                        )}
                        <button
                          onClick={() => setAiOpen(true)}
                          className="bg-[#7C3AED] hover:bg-[#6D28D9] text-white px-3.5 py-1.5 rounded-md text-[13px] font-semibold flex items-center gap-1.5"
                        >
                          <Sparkles className="w-4 h-4" /> Classroom AI
                        </button>
                      </div>
                    </div>
                  </div>

                  {/* Classroom Tabs: Stream, Materials, Assignments, People, Settings (Admin/Owner) */}
                  <div className="flex border-b campus-divider px-3 overflow-x-auto">
                    {[
                      { id: 'stream', label: 'Stream' },
                      { id: 'materials', label: 'Materials' },
                      { id: 'assignments', label: 'Assignments' },
                      { id: 'people', label: 'People' },
                      ...(isClassStaff ? [{ id: 'settings', label: 'Settings' }] : []),
                    ].map((t) => (
                      <button
                        key={t.id}
                        onClick={() => setClassTab(t.id)}
                        className={`px-4 py-3 text-[14px] font-semibold border-b-[3px] whitespace-nowrap ${
                          classTab === t.id
                            ? 'border-[#1877F2] text-[#1877F2]'
                            : 'border-transparent text-[var(--text-secondary)]'
                        }`}
                      >
                        {t.label}
                      </button>
                    ))}
                  </div>
                </div>

                {/* Tab 1: Stream */}
                {classTab === 'stream' && (
                  <div className="space-y-4">
                    <form onSubmit={handlePostAnnouncement} className="campus-card p-4 space-y-2.5">
                      <input
                        type="text"
                        value={annForm.title}
                        onChange={(e) => setAnnForm((f) => ({ ...f, title: e.target.value }))}
                        placeholder="Announcement title (optional)"
                        className="campus-input w-full rounded-md px-3 py-2 text-[14px]"
                      />
                      <textarea
                        rows={2}
                        required
                        value={annForm.content}
                        onChange={(e) => setAnnForm((f) => ({ ...f, content: e.target.value }))}
                        placeholder="Announce something to your class..."
                        className="campus-input w-full rounded-md px-3 py-2 text-[14px]"
                      />
                      <div className="flex justify-end">
                        <button type="submit" className="campus-btn-primary px-4 py-1.5 text-[13px]">
                          Post to Stream
                        </button>
                      </div>
                    </form>

                    {classroomDetail.announcements.map((a) => (
                      <div key={a.id} className="campus-card p-4 space-y-1.5">
                        <div className="flex items-center justify-between">
                          <div className="flex items-center gap-2">
                            <span className="font-semibold text-[14px]">{a.author_name}</span>
                            <TeacherBadge isTeacher={a.author_is_teacher} compact />
                            <span className="text-[12px] text-[var(--text-secondary)]">
                              {formatRelativeTime(a.created_at)}
                            </span>
                          </div>
                          {(isClassStaff || a.author_id === user?.id) && (
                            <button
                              onClick={async () => {
                                await apiRequest(`/classrooms/${selectedClassroomId}/announcements/${a.id}`, {
                                  method: 'DELETE',
                                });
                                loadClassroomDetail(selectedClassroomId);
                              }}
                              className="text-[#FA383E] p-1"
                            >
                              <Trash2 className="w-4 h-4" />
                            </button>
                          )}
                        </div>
                        {a.title && <h4 className="font-bold text-[16px]">{a.title}</h4>}
                        <p className="text-[14px] whitespace-pre-line">{a.content}</p>
                      </div>
                    ))}
                  </div>
                )}

                {/* Tab 2: Materials */}
                {classTab === 'materials' && (
                  <div className="space-y-3">
                    <div className="flex justify-between items-center">
                      <h3 className="font-bold text-[16px]">Classroom Materials</h3>
                      <button
                        onClick={() => setMatOpen(true)}
                        className="campus-btn-primary px-3.5 py-1.5 text-[13px] flex items-center gap-1"
                      >
                        <Upload className="w-4 h-4" /> Upload Material
                      </button>
                    </div>

                    {classroomDetail.materials.length === 0 ? (
                      <div className="campus-card p-6 text-center text-[var(--text-secondary)]">
                        No materials shared yet.
                      </div>
                    ) : (
                      classroomDetail.materials.map((m) => (
                        <div key={m.id} className="campus-card p-4 space-y-2">
                          <div className="flex items-center justify-between">
                            <div>
                              <h4 className="font-bold text-[15px] flex items-center gap-2">
                                {m.title}
                                {m.is_teacher_only && (
                                  <span className="text-[11px] bg-[#FA383E]/15 text-[#FA383E] px-2 py-0.5 rounded-full">
                                    Teacher Only
                                  </span>
                                )}
                              </h4>
                              <p className="text-[12px] text-[var(--text-secondary)]">
                                {m.material_type} • uploaded by {m.uploader_name}
                              </p>
                            </div>
                          </div>
                          {m.description && <p className="text-[14px]">{m.description}</p>}
                          {m.external_url && (
                            <a
                              href={m.external_url}
                              target="_blank"
                              rel="noreferrer"
                              className="text-[13px] text-[#1877F2] hover:underline block"
                            >
                              {m.external_url}
                            </a>
                          )}
                          {(m.attachments || []).map((att, idx) => (
                            <div key={idx} className="flex items-center justify-between p-2 rounded bg-[var(--bg-input)] text-[13px]">
                              <span className="truncate">{att.fileName}</span>
                              <div className="flex gap-1.5">
                                {att.mediaType === 'pdf' && (
                                  <button
                                    onClick={() => setPdfPreview({ file_key: att.fileKey, file_name: att.fileName })}
                                    className="campus-btn-secondary px-2.5 py-1 text-[12px]"
                                  >
                                    Preview
                                  </button>
                                )}
                                <button
                                  onClick={() => handleDownloadMaterial(m, att, false)}
                                  className="campus-btn-primary px-2.5 py-1 text-[12px]"
                                >
                                  Download
                                </button>
                                <button
                                  onClick={() => handleDownloadMaterial(m, att, true)}
                                  className="px-2.5 py-1 rounded bg-[#F3E8FF] dark:bg-[#7C3AED]/20 text-[#7C3AED] font-semibold text-[12px] flex items-center gap-1"
                                >
                                  <Sparkles className="w-3 h-3" /> AI Analyze
                                </button>
                              </div>
                            </div>
                          ))}
                        </div>
                      ))
                    )}
                  </div>
                )}

                {/* Tab 3: Assignments */}
                {classTab === 'assignments' && (
                  <div className="space-y-3">
                    <div className="flex justify-between items-center">
                      <h3 className="font-bold text-[16px]">Assignments</h3>
                      {isClassStaff && (
                        <button
                          onClick={() => setAssnOpen(true)}
                          className="campus-btn-primary px-3.5 py-1.5 text-[13px] flex items-center gap-1"
                        >
                          <ClipboardList className="w-4 h-4" /> Create Assignment
                        </button>
                      )}
                    </div>

                    {classroomDetail.assignments.map((a) => (
                      <div key={a.id} className="campus-card p-4 space-y-2.5">
                        <div className="flex flex-wrap items-start justify-between gap-2">
                          <div>
                            <h4 className="font-bold text-[16px]">{a.title}</h4>
                            <p className="text-[12px] text-[var(--text-secondary)]">
                              Max Marks: {a.max_marks}{' '}
                              {a.due_date ? `• Due ${new Date(a.due_date).toLocaleString()}` : ''}
                            </p>
                          </div>
                          <span className="rounded-full bg-[#E7F3FF] dark:bg-[#263951] text-[#1877F2] px-2.5 py-0.5 text-[12px] font-semibold capitalize">
                            {a.my_submission_status || 'assigned'}
                          </span>
                        </div>
                        <p className="text-[14px] whitespace-pre-line">{a.instructions}</p>

                        {a.my_marks !== null && a.my_marks !== undefined && (
                          <div className="rounded-md bg-[#42B72A]/15 text-[#42B72A] p-2.5 text-[13px]">
                            <strong>
                              Grade: {a.my_marks}/{a.max_marks}
                            </strong>
                            {a.my_feedback && <p className="text-[var(--text-primary)] mt-0.5">{a.my_feedback}</p>}
                          </div>
                        )}

                        <div className="flex flex-wrap gap-2 pt-1">
                          <button
                            onClick={() => setSubmitModalAssn(a)}
                            className="campus-btn-primary px-3.5 py-1.5 text-[13px]"
                          >
                            {a.my_submission_id ? 'Resubmit Work' : 'Submit Work (PDF / Photos)'}
                          </button>
                          {isClassStaff && (
                            <button
                              onClick={() => openSubmissionsForGrading(a)}
                              className="campus-btn-secondary px-3.5 py-1.5 text-[13px]"
                            >
                              View &amp; Grade Submissions
                            </button>
                          )}
                        </div>
                      </div>
                    ))}
                  </div>
                )}

                {/* Tab 4: People & Classroom Admin */}
                {classTab === 'people' && (
                  <div className="campus-card p-4 space-y-4">
                    {isClassStaff && (
                      <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b campus-divider">
                        <div className="flex items-center gap-2">
                          <input
                            type="text"
                            value={inviteUsername}
                            onChange={(e) => setInviteUsername(e.target.value)}
                            placeholder="Add member by username"
                            className="campus-input rounded-md px-3 py-1.5 text-[13px]"
                          />
                          <button
                            onClick={async () => {
                              await apiRequest(`/classrooms/${selectedClassroomId}/invite`, {
                                method: 'POST',
                                body: { userIdOrUsername: inviteUsername },
                              });
                              setInviteUsername('');
                              loadClassroomDetail(selectedClassroomId);
                            }}
                            className="campus-btn-primary px-3 py-1.5 text-[13px]"
                          >
                            Add Member
                          </button>
                        </div>
                        <label className="flex items-center gap-2 text-[13px] font-medium">
                          <input
                            type="checkbox"
                            checked={Boolean(classroomDetail.classroom.only_admins_can_post)}
                            onChange={async (e) => {
                              await apiRequest(`/classrooms/${selectedClassroomId}`, {
                                method: 'PATCH',
                                body: { onlyAdminsCanPost: e.target.checked },
                              });
                              loadClassroomDetail(selectedClassroomId);
                            }}
                          />
                          Only owners/admins can post
                        </label>
                      </div>
                    )}

                    <div className="space-y-2">
                      {classroomDetail.members.map((m) => (
                        <div key={m.id} className="flex items-center justify-between p-2 rounded-md hover:bg-[var(--bg-input)]">
                          <div className="flex items-center gap-2.5">
                            <Avatar name={m.full_name} srcKey={m.avatar_key} size={36} />
                            <div>
                              <div className="flex items-center gap-1.5 font-semibold text-[14px]">
                                <span>{m.full_name}</span>
                                <TeacherBadge isTeacher={m.is_teacher} compact />
                                <span className="text-[11px] uppercase px-2 py-0.5 rounded-full bg-[var(--bg-input)]">
                                  {m.role}
                                </span>
                              </div>
                              <p className="text-[12px] text-[var(--text-secondary)]">@{m.username}</p>
                            </div>
                          </div>
                          {isClassStaff && m.role !== 'owner' && (
                            <div className="flex items-center gap-1.5">
                              <button
                                onClick={async () => {
                                  await apiRequest(`/classrooms/${selectedClassroomId}/members/${m.user_id}`, {
                                    method: 'PATCH',
                                    body: { isMuted: !m.is_muted },
                                  });
                                  loadClassroomDetail(selectedClassroomId);
                                }}
                                className="campus-btn-secondary px-2.5 py-1 text-[12px]"
                              >
                                {m.is_muted ? 'Unmute' : 'Mute'}
                              </button>
                              <button
                                onClick={async () => {
                                  await apiRequest(`/classrooms/${selectedClassroomId}/members/${m.user_id}`, {
                                    method: 'PATCH',
                                    body: { role: m.role === 'admin' ? 'member' : 'admin' },
                                  });
                                  loadClassroomDetail(selectedClassroomId);
                                }}
                                className="campus-btn-secondary px-2.5 py-1 text-[12px]"
                              >
                                {m.role === 'admin' ? 'Demote' : 'Make Admin'}
                              </button>
                              <button
                                onClick={async () => {
                                  await apiRequest(`/classrooms/${selectedClassroomId}/members/${m.user_id}`, {
                                    method: 'PATCH',
                                    body: { remove: true },
                                  });
                                  loadClassroomDetail(selectedClassroomId);
                                }}
                                className="text-[#FA383E] text-[12px] px-2 py-1"
                              >
                                Remove
                              </button>
                            </div>
                          )}
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                {/* Tab 5: Classroom Settings (Admin/Owner Only) */}
                {classTab === 'settings' && isClassStaff && (
                  <div className="campus-card p-4 sm:p-6 space-y-6">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <h3 className="text-[17px] font-bold flex items-center gap-1.5">
                          <Settings className="w-5 h-5 text-[#1877F2]" /> Classroom Settings
                        </h3>
                        <p className="text-[13px] text-[var(--text-secondary)]">
                          Manage classroom details, visibility, posting permissions, join code, and requests.
                        </p>
                      </div>
                      {classroomDetail.classroom.join_code && (
                        <button
                          type="button"
                          onClick={async () => {
                            await apiRequest(`/classrooms/${selectedClassroomId}`, {
                              method: 'PATCH',
                              body: { regenerateJoinCode: true },
                            });
                            await loadClassroomDetail(selectedClassroomId);
                            showToast('New join code generated');
                          }}
                          className="campus-btn-secondary px-3 py-1.5 text-[12px]"
                        >
                          Regenerate Join Code ({classroomDetail.classroom.join_code})
                        </button>
                      )}
                    </div>

                    <form onSubmit={handleSaveClassroomSettings} className="space-y-3 max-w-2xl">
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                        <div>
                          <label className="block text-[12px] font-semibold mb-1">Classroom Name *</label>
                          <input
                            type="text"
                            required
                            value={classSettingsForm.name}
                            onChange={(e) => setClassSettingsForm((f) => ({ ...f, name: e.target.value }))}
                            className="campus-input w-full rounded-md px-3 py-2 text-[14px]"
                          />
                        </div>
                        <div>
                          <label className="block text-[12px] font-semibold mb-1">Subject</label>
                          <input
                            type="text"
                            value={classSettingsForm.subject}
                            onChange={(e) => setClassSettingsForm((f) => ({ ...f, subject: e.target.value }))}
                            className="campus-input w-full rounded-md px-3 py-2 text-[14px]"
                          />
                        </div>
                        <div>
                          <label className="block text-[12px] font-semibold mb-1">Course</label>
                          <input
                            type="text"
                            value={classSettingsForm.course}
                            onChange={(e) => setClassSettingsForm((f) => ({ ...f, course: e.target.value }))}
                            className="campus-input w-full rounded-md px-3 py-2 text-[14px]"
                          />
                        </div>
                        <div>
                          <label className="block text-[12px] font-semibold mb-1">Branch</label>
                          <input
                            type="text"
                            value={classSettingsForm.branch}
                            onChange={(e) => setClassSettingsForm((f) => ({ ...f, branch: e.target.value }))}
                            className="campus-input w-full rounded-md px-3 py-2 text-[14px]"
                          />
                        </div>
                      </div>
                      <div>
                        <label className="block text-[12px] font-semibold mb-1">Description</label>
                        <textarea
                          rows={2}
                          value={classSettingsForm.description}
                          onChange={(e) => setClassSettingsForm((f) => ({ ...f, description: e.target.value }))}
                          className="campus-input w-full rounded-md px-3 py-2 text-[14px]"
                        />
                      </div>
                      <div>
                        <label className="block text-[12px] font-semibold mb-1">Classroom Rules</label>
                        <textarea
                          rows={2}
                          value={classSettingsForm.rules}
                          onChange={(e) => setClassSettingsForm((f) => ({ ...f, rules: e.target.value }))}
                          className="campus-input w-full rounded-md px-3 py-2 text-[14px]"
                        />
                      </div>
                      <div>
                        <label className="block text-[12px] font-semibold mb-1">Visibility</label>
                        <select
                          value={classSettingsForm.visibility}
                          onChange={(e) => setClassSettingsForm((f) => ({ ...f, visibility: e.target.value }))}
                          className="campus-input w-full rounded-md px-3 py-2 text-[14px]"
                        >
                          <option value="private">Private (Join Code / Approval Required)</option>
                          <option value="public">Public (Open Discovery)</option>
                        </select>
                      </div>
                      <div className="flex flex-wrap gap-4 pt-1 text-[13px]">
                        <label className="flex items-center gap-2">
                          <input
                            type="checkbox"
                            checked={classSettingsForm.onlyAdminsCanPost}
                            onChange={(e) =>
                              setClassSettingsForm((f) => ({ ...f, onlyAdminsCanPost: e.target.checked }))
                            }
                          />
                          <span>Only owners/admins can post announcements &amp; materials</span>
                        </label>
                        <label className="flex items-center gap-2">
                          <input
                            type="checkbox"
                            checked={classSettingsForm.isArchived}
                            onChange={(e) =>
                              setClassSettingsForm((f) => ({ ...f, isArchived: e.target.checked }))
                            }
                          />
                          <span>Archive classroom</span>
                        </label>
                      </div>
                      <button type="submit" className="campus-btn-primary px-5 py-2 text-[14px]">
                        Save Classroom Settings
                      </button>
                    </form>

                    {/* Pending Classroom Join Requests */}
                    <div className="border-t campus-divider pt-4 space-y-2.5">
                      <h4 className="font-bold text-[15px]">
                        Pending Join Requests ({classroomDetail.joinRequests?.length || 0})
                      </h4>
                      {!classroomDetail.joinRequests?.length ? (
                        <p className="text-[13px] text-[var(--text-secondary)]">No pending join requests.</p>
                      ) : (
                        classroomDetail.joinRequests.map((reqItem) => (
                          <div
                            key={reqItem.id}
                            className="flex items-center justify-between p-2.5 rounded-md border campus-divider text-[13px]"
                          >
                            <div>
                              <span className="font-semibold">{reqItem.full_name}</span> (@{reqItem.username})
                              {reqItem.college && (
                                <span className="text-[var(--text-secondary)]"> • {reqItem.college}</span>
                              )}
                            </div>
                            <div className="flex gap-2">
                              <button
                                onClick={async () => {
                                  await apiRequest(
                                    `/classrooms/${selectedClassroomId}/requests/${reqItem.id}`,
                                    { method: 'PATCH', body: { decision: 'approved' } }
                                  );
                                  loadClassroomDetail(selectedClassroomId);
                                }}
                                className="campus-btn-primary px-3 py-1 text-[12px]"
                              >
                                Approve
                              </button>
                              <button
                                onClick={async () => {
                                  await apiRequest(
                                    `/classrooms/${selectedClassroomId}/requests/${reqItem.id}`,
                                    { method: 'PATCH', body: { decision: 'rejected' } }
                                  );
                                  loadClassroomDetail(selectedClassroomId);
                                }}
                                className="campus-btn-secondary px-3 py-1 text-[12px] text-[#FA383E]"
                              >
                                Reject
                              </button>
                            </div>
                          </div>
                        ))
                      )}
                    </div>

                    {isClassOwner && (
                      <div className="border-t campus-divider pt-4 flex flex-wrap items-center justify-between gap-3">
                        <div>
                          <h4 className="font-bold text-[15px] text-[#FA383E]">Delete Classroom</h4>
                          <p className="text-[12px] text-[var(--text-secondary)]">
                            Permanently delete this classroom along with its announcements, materials, and assignments.
                          </p>
                        </div>
                        <button
                          type="button"
                          onClick={() =>
                            setDeleteTarget({
                              type: 'classroom',
                              id: selectedClassroomId,
                              name: classroomDetail.classroom.name,
                            })
                          }
                          className="bg-[#FA383E] hover:bg-[#e02d33] text-white px-4 py-2 rounded-md text-[13px] font-semibold flex items-center gap-1.5"
                        >
                          <Trash2 className="w-4 h-4" /> Delete Classroom
                        </button>
                      </div>
                    )}
                  </div>
                )}
              </>
            )}
          </div>
        </div>
      )}

      {/* ==================== COMMUNITIES SECTION ==================== */}
      {section === 'communities' && (
        <div className="grid grid-cols-1 lg:grid-cols-[290px_1fr] gap-4">
          <aside className="space-y-4">
            <div className="campus-card p-3 space-y-2">
              <h2 className="font-bold text-[15px] px-1">My Communities</h2>
              {myCommunities.length === 0 ? (
                <p className="text-[13px] text-[var(--text-secondary)] px-1">
                  Join or create a study community!
                </p>
              ) : (
                myCommunities.map((com) => {
                  const canDelete =
                    com.owner_id === user?.id ||
                    com.my_role === 'owner' ||
                    user?.roles?.includes('platform_admin');
                  return (
                    <div
                      key={com.id}
                      className={`flex items-center gap-1 rounded-lg ${
                        selectedCommunityId === com.id
                          ? 'bg-[#E7F3FF] dark:bg-[#263951] text-[#1877F2]'
                          : 'hover:bg-[var(--bg-input)]'
                      }`}
                    >
                      <button
                        onClick={() => setSelectedCommunityId(com.id)}
                        className="flex-1 min-w-0 text-left p-2.5"
                      >
                        <p className="font-semibold text-[14px] truncate">{com.name}</p>
                        <p className="text-[12px] text-[var(--text-secondary)] truncate">
                          {com.category} • {com.my_role}
                        </p>
                      </button>
                      {canDelete && (
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            setDeleteTarget({ type: 'community', id: com.id, name: com.name });
                          }}
                          title="Delete created community"
                          className="p-2 mr-1 rounded-md text-[#FA383E] hover:bg-[#FA383E]/10"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      )}
                    </div>
                  );
                })
              )}
            </div>

            <div className="campus-card p-3 space-y-2">
              <h2 className="font-bold text-[15px] px-1">Discover Communities</h2>
              {discoverCommunities.map((com) => (
                <div key={com.id} className="p-2 rounded-lg border campus-divider space-y-1.5">
                  <p className="font-semibold text-[13px]">{com.name}</p>
                  <p className="text-[11px] text-[var(--text-secondary)]">
                    {com.category} • {com.member_count} members
                  </p>
                  <button
                    onClick={async () => {
                      await apiRequest(`/communities/${com.id}/join`, { method: 'POST' });
                      await loadCommunities();
                      setSelectedCommunityId(com.id);
                    }}
                    className="campus-btn-secondary w-full py-1 text-[12px]"
                  >
                    Join Community
                  </button>
                </div>
              ))}
            </div>
          </aside>

          <div className="space-y-4">
            {!communityDetail ? (
              <div className="campus-card p-10 text-center space-y-2">
                <Users className="w-10 h-10 text-[#42B72A] mx-auto" />
                <h3 className="text-[18px] font-bold">Select or Create an Educational Community</h3>
                <p className="text-[14px] text-[var(--text-secondary)]">
                  Any student or teacher can create Python, AI, Placement Prep, or College communities.
                </p>
              </div>
            ) : (
              <>
                <div className="campus-card p-4 space-y-3">
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div>
                      <h2 className="text-[20px] font-bold">{communityDetail.community.name}</h2>
                      <p className="text-[13px] text-[var(--text-secondary)]">
                        {communityDetail.community.category} • {communityDetail.members.length} members
                      </p>
                    </div>
                    <span className="rounded-full bg-[#E7F3FF] text-[#1877F2] px-3 py-1 text-[12px] font-semibold">
                      Role: {communityDetail.membership?.role || 'Visitor'}
                    </span>
                  </div>
                  {communityDetail.community.rules && (
                    <p className="text-[13px] bg-[var(--bg-input)] rounded-md p-2.5">
                      <strong>Rules:</strong> {communityDetail.community.rules}
                    </p>
                  )}
                  <div className="flex border-t campus-divider pt-2 gap-2 overflow-x-auto">
                    {[
                      { id: 'feed', label: 'Feed' },
                      { id: 'chat', label: 'Group Messages' },
                      { id: 'members', label: 'Members' },
                      ...(isComAdmin ? [{ id: 'settings', label: 'Settings' }] : []),
                    ].map((t) => (
                      <button
                        key={t.id}
                        onClick={() => setComTab(t.id)}
                        className={`px-3.5 py-1.5 rounded-md text-[13px] font-semibold whitespace-nowrap ${
                          comTab === t.id
                            ? 'bg-[#1877F2] text-white'
                            : 'bg-[var(--bg-input)] text-[var(--text-secondary)]'
                        }`}
                      >
                        {t.label}
                      </button>
                    ))}
                  </div>
                </div>

                {comTab === 'feed' && (
                  <div className="space-y-4">
                    <form onSubmit={handleCommunityPost} className="campus-card p-4 space-y-2">
                      <input
                        type="text"
                        value={comPostForm.title}
                        onChange={(e) => setComPostForm((f) => ({ ...f, title: e.target.value }))}
                        placeholder="Post title (optional)"
                        className="campus-input w-full rounded-md px-3 py-2 text-[14px]"
                      />
                      <textarea
                        rows={2}
                        required
                        value={comPostForm.content}
                        onChange={(e) => setComPostForm((f) => ({ ...f, content: e.target.value }))}
                        placeholder="Share resources, questions, or updates with the community..."
                        className="campus-input w-full rounded-md px-3 py-2 text-[14px]"
                      />
                      <div className="flex justify-end">
                        <button type="submit" className="campus-btn-primary px-4 py-1.5 text-[13px]">
                          Publish
                        </button>
                      </div>
                    </form>

                    {communityDetail.posts.map((p) => (
                      <div key={p.id} className="campus-card p-4 space-y-1.5">
                        <div className="flex items-center justify-between">
                          <div className="flex items-center gap-2">
                            <span className="font-semibold text-[14px]">{p.author_name}</span>
                            <TeacherBadge isTeacher={p.author_is_teacher} compact />
                            {p.is_pinned && (
                              <span className="text-[11px] text-[#1877F2] font-semibold flex items-center gap-0.5">
                                <Pin className="w-3 h-3" /> Pinned
                              </span>
                            )}
                          </div>
                          {isComStaff && (
                            <div className="flex gap-2">
                              <button
                                onClick={async () => {
                                  await apiRequest(`/communities/${selectedCommunityId}/posts/${p.id}`, {
                                    method: 'PATCH',
                                    body: { isPinned: !p.is_pinned },
                                  });
                                  loadCommunityDetail(selectedCommunityId);
                                }}
                                className="text-[12px] text-[#1877F2]"
                              >
                                {p.is_pinned ? 'Unpin' : 'Pin'}
                              </button>
                              <button
                                onClick={async () => {
                                  await apiRequest(`/communities/${selectedCommunityId}/posts/${p.id}`, {
                                    method: 'PATCH',
                                    body: { remove: true },
                                  });
                                  loadCommunityDetail(selectedCommunityId);
                                }}
                                className="text-[12px] text-[#FA383E]"
                              >
                                Remove
                              </button>
                            </div>
                          )}
                        </div>
                        {p.title && <h4 className="font-bold text-[15px]">{p.title}</h4>}
                        <p className="text-[14px] whitespace-pre-line">{p.content}</p>
                      </div>
                    ))}
                  </div>
                )}

                {comTab === 'chat' && (
                  <div className="campus-card p-4 space-y-3">
                    <div className="max-h-96 overflow-y-auto space-y-2">
                      {communityDetail.messages.map((m) => (
                        <div key={m.id} className="p-2.5 rounded-lg bg-[var(--bg-input)] text-[14px]">
                          <span className="font-semibold text-[13px]">{m.sender_name}: </span>
                          <span>{m.content}</span>
                        </div>
                      ))}
                    </div>
                    <form onSubmit={handleCommunityMsg} className="flex gap-2">
                      <input
                        type="text"
                        value={comMsgInput}
                        onChange={(e) => setComMsgInput(e.target.value)}
                        placeholder="Send a community message..."
                        className="campus-input flex-1 rounded-full px-4 py-2 text-[14px]"
                      />
                      <button type="submit" className="campus-btn-primary px-4 py-2 rounded-full">
                        <Send className="w-4 h-4" />
                      </button>
                    </form>
                  </div>
                )}

                {comTab === 'members' && (
                  <div className="campus-card p-4 space-y-2">
                    {communityDetail.members.map((m) => (
                      <div key={m.id} className="flex items-center justify-between p-2 rounded hover:bg-[var(--bg-input)]">
                        <div className="flex items-center gap-2">
                          <Avatar name={m.full_name} srcKey={m.avatar_key} size={34} />
                          <div>
                            <span className="font-semibold text-[14px]">{m.full_name}</span>{' '}
                            <span className="text-[11px] uppercase px-2 py-0.5 rounded-full bg-[var(--bg-input)]">
                              {m.role}
                            </span>
                          </div>
                        </div>
                        {isComStaff && m.role !== 'owner' && (
                          <div className="flex flex-wrap gap-1.5">
                            <button
                              onClick={async () => {
                                await apiRequest(`/communities/${selectedCommunityId}/members/${m.user_id}`, {
                                  method: 'PATCH',
                                  body: { isMuted: !m.is_muted },
                                });
                                loadCommunityDetail(selectedCommunityId);
                              }}
                              className="campus-btn-secondary px-2.5 py-1 text-[12px]"
                            >
                              {m.is_muted ? 'Unmute' : 'Mute'}
                            </button>
                            {isComAdmin && (
                              <button
                                onClick={async () => {
                                  await apiRequest(`/communities/${selectedCommunityId}/members/${m.user_id}`, {
                                    method: 'PATCH',
                                    body: { role: m.role === 'admin' ? 'member' : 'admin' },
                                  });
                                  loadCommunityDetail(selectedCommunityId);
                                }}
                                className="campus-btn-secondary px-2.5 py-1 text-[12px]"
                              >
                                {m.role === 'admin' ? 'Remove Admin' : 'Make Admin'}
                              </button>
                            )}
                            <button
                              onClick={async () => {
                                await apiRequest(`/communities/${selectedCommunityId}/members/${m.user_id}`, {
                                  method: 'PATCH',
                                  body: { role: m.role === 'moderator' ? 'member' : 'moderator' },
                                });
                                loadCommunityDetail(selectedCommunityId);
                              }}
                              className="campus-btn-secondary px-2.5 py-1 text-[12px]"
                            >
                              {m.role === 'moderator' ? 'Demote' : 'Make Moderator'}
                            </button>
                            <button
                              onClick={async () => {
                                await apiRequest(`/communities/${selectedCommunityId}/members/${m.user_id}`, {
                                  method: 'PATCH',
                                  body: { remove: true },
                                });
                                loadCommunityDetail(selectedCommunityId);
                              }}
                              className="text-[#FA383E] text-[12px] px-2"
                            >
                              Remove
                            </button>
                          </div>
                        )}
                      </div>
                    ))}
                  </div>
                )}

                {comTab === 'settings' && isComAdmin && (
                  <div className="campus-card p-4 sm:p-6 space-y-6">
                    <div>
                      <h3 className="text-[17px] font-bold flex items-center gap-1.5">
                        <Settings className="w-5 h-5 text-[#1877F2]" /> Community Settings
                      </h3>
                      <p className="text-[13px] text-[var(--text-secondary)]">
                        Configure community details, rules, visibility, posting permissions, and join requests.
                      </p>
                    </div>

                    <form onSubmit={handleSaveCommunitySettings} className="space-y-3 max-w-2xl">
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                        <div>
                          <label className="block text-[12px] font-semibold mb-1">Community Name *</label>
                          <input
                            type="text"
                            required
                            value={comSettingsForm.name}
                            onChange={(e) => setComSettingsForm((f) => ({ ...f, name: e.target.value }))}
                            className="campus-input w-full rounded-md px-3 py-2 text-[14px]"
                          />
                        </div>
                        <div>
                          <label className="block text-[12px] font-semibold mb-1">Category</label>
                          <input
                            type="text"
                            value={comSettingsForm.category}
                            onChange={(e) => setComSettingsForm((f) => ({ ...f, category: e.target.value }))}
                            className="campus-input w-full rounded-md px-3 py-2 text-[14px]"
                          />
                        </div>
                      </div>
                      <div>
                        <label className="block text-[12px] font-semibold mb-1">Description</label>
                        <textarea
                          rows={2}
                          value={comSettingsForm.description}
                          onChange={(e) => setComSettingsForm((f) => ({ ...f, description: e.target.value }))}
                          className="campus-input w-full rounded-md px-3 py-2 text-[14px]"
                        />
                      </div>
                      <div>
                        <label className="block text-[12px] font-semibold mb-1">Community Rules</label>
                        <textarea
                          rows={2}
                          value={comSettingsForm.rules}
                          onChange={(e) => setComSettingsForm((f) => ({ ...f, rules: e.target.value }))}
                          className="campus-input w-full rounded-md px-3 py-2 text-[14px]"
                        />
                      </div>
                      <div>
                        <label className="block text-[12px] font-semibold mb-1">Visibility</label>
                        <select
                          value={comSettingsForm.visibility}
                          onChange={(e) => setComSettingsForm((f) => ({ ...f, visibility: e.target.value }))}
                          className="campus-input w-full rounded-md px-3 py-2 text-[14px]"
                        >
                          <option value="public">Public (Open Join)</option>
                          <option value="private">Private (Approval Required)</option>
                        </select>
                      </div>
                      <label className="flex items-center gap-2 text-[13px] pt-1">
                        <input
                          type="checkbox"
                          checked={comSettingsForm.onlyStaffCanPost}
                          onChange={(e) =>
                            setComSettingsForm((f) => ({ ...f, onlyStaffCanPost: e.target.checked }))
                          }
                        />
                        <span>Only owners, admins, and moderators can publish posts</span>
                      </label>
                      <button type="submit" className="campus-btn-primary px-5 py-2 text-[14px]">
                        Save Community Settings
                      </button>
                    </form>

                    {/* Pending Community Join Requests */}
                    <div className="border-t campus-divider pt-4 space-y-2.5">
                      <h4 className="font-bold text-[15px]">
                        Pending Join Requests ({communityDetail.joinRequests?.length || 0})
                      </h4>
                      {!communityDetail.joinRequests?.length ? (
                        <p className="text-[13px] text-[var(--text-secondary)]">No pending join requests.</p>
                      ) : (
                        communityDetail.joinRequests.map((reqItem) => (
                          <div
                            key={reqItem.id}
                            className="flex items-center justify-between p-2.5 rounded-md border campus-divider text-[13px]"
                          >
                            <div>
                              <span className="font-semibold">{reqItem.full_name}</span> (@{reqItem.username})
                            </div>
                            <div className="flex gap-2">
                              <button
                                onClick={async () => {
                                  await apiRequest(
                                    `/communities/${selectedCommunityId}/requests/${reqItem.id}`,
                                    { method: 'PATCH', body: { decision: 'approved' } }
                                  );
                                  loadCommunityDetail(selectedCommunityId);
                                }}
                                className="campus-btn-primary px-3 py-1 text-[12px]"
                              >
                                Approve
                              </button>
                              <button
                                onClick={async () => {
                                  await apiRequest(
                                    `/communities/${selectedCommunityId}/requests/${reqItem.id}`,
                                    { method: 'PATCH', body: { decision: 'rejected' } }
                                  );
                                  loadCommunityDetail(selectedCommunityId);
                                }}
                                className="campus-btn-secondary px-3 py-1 text-[12px] text-[#FA383E]"
                              >
                                Reject
                              </button>
                            </div>
                          </div>
                        ))
                      )}
                    </div>

                    {isComOwner && (
                      <div className="border-t campus-divider pt-4 flex flex-wrap items-center justify-between gap-3">
                        <div>
                          <h4 className="font-bold text-[15px] text-[#FA383E]">Delete Community</h4>
                          <p className="text-[12px] text-[var(--text-secondary)]">
                            Permanently delete this community along with its posts, group messages, and member list.
                          </p>
                        </div>
                        <button
                          type="button"
                          onClick={() =>
                            setDeleteTarget({
                              type: 'community',
                              id: selectedCommunityId,
                              name: communityDetail.community.name,
                            })
                          }
                          className="bg-[#FA383E] hover:bg-[#e02d33] text-white px-4 py-2 rounded-md text-[13px] font-semibold flex items-center gap-1.5"
                        >
                          <Trash2 className="w-4 h-4" /> Delete Community
                        </button>
                      </div>
                    )}
                  </div>
                )}
              </>
            )}
          </div>
        </div>
      )}

      {/* Create Classroom Modal */}
      {createClassOpen && (
        <div className="fixed inset-0 z-50 bg-black/60 flex items-center justify-center p-4">
          <form onSubmit={handleCreateClassroom} className="campus-card w-full max-w-md p-5 space-y-3">
            <h3 className="text-[18px] font-bold">Create Classroom</h3>
            <input
              required
              value={newClass.name}
              onChange={(e) => setNewClass((c) => ({ ...c, name: e.target.value }))}
              placeholder="Classroom Name *"
              className="campus-input w-full rounded-md px-3 py-2 text-[14px]"
            />
            <input
              value={newClass.subject}
              onChange={(e) => setNewClass((c) => ({ ...c, subject: e.target.value }))}
              placeholder="Subject"
              className="campus-input w-full rounded-md px-3 py-2 text-[14px]"
            />
            <textarea
              rows={2}
              value={newClass.description}
              onChange={(e) => setNewClass((c) => ({ ...c, description: e.target.value }))}
              placeholder="Description"
              className="campus-input w-full rounded-md px-3 py-2 text-[14px]"
            />
            <select
              value={newClass.visibility}
              onChange={(e) => setNewClass((c) => ({ ...c, visibility: e.target.value }))}
              className="campus-input w-full rounded-md px-3 py-2 text-[14px]"
            >
              <option value="private">Private (Join Code / Request)</option>
              <option value="public">Public (Open Discovery)</option>
            </select>
            <div className="flex justify-end gap-2 pt-2">
              <button type="button" onClick={() => setCreateClassOpen(false)} className="campus-btn-secondary px-4 py-2 text-[13px]">
                Cancel
              </button>
              <button type="submit" className="campus-btn-primary px-4 py-2 text-[13px]">
                Create
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Create Community Modal */}
      {createComOpen && (
        <div className="fixed inset-0 z-50 bg-black/60 flex items-center justify-center p-4">
          <form onSubmit={handleCreateCommunity} className="campus-card w-full max-w-md p-5 space-y-3">
            <h3 className="text-[18px] font-bold">Create Community</h3>
            <input
              required
              value={newCom.name}
              onChange={(e) => setNewCom((c) => ({ ...c, name: e.target.value }))}
              placeholder="Community Name *"
              className="campus-input w-full rounded-md px-3 py-2 text-[14px]"
            />
            <input
              value={newCom.category}
              onChange={(e) => setNewCom((c) => ({ ...c, category: e.target.value }))}
              placeholder="Category (e.g., AI, Python, Placements)"
              className="campus-input w-full rounded-md px-3 py-2 text-[14px]"
            />
            <textarea
              rows={2}
              value={newCom.description}
              onChange={(e) => setNewCom((c) => ({ ...c, description: e.target.value }))}
              placeholder="Description"
              className="campus-input w-full rounded-md px-3 py-2 text-[14px]"
            />
            <textarea
              rows={2}
              value={newCom.rules}
              onChange={(e) => setNewCom((c) => ({ ...c, rules: e.target.value }))}
              placeholder="Community Rules"
              className="campus-input w-full rounded-md px-3 py-2 text-[14px]"
            />
            <div className="flex justify-end gap-2 pt-2">
              <button type="button" onClick={() => setCreateComOpen(false)} className="campus-btn-secondary px-4 py-2 text-[13px]">
                Cancel
              </button>
              <button type="submit" className="campus-btn-primary px-4 py-2 text-[13px]">
                Create Community
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Upload Material Modal */}
      {matOpen && (
        <div className="fixed inset-0 z-50 bg-black/60 flex items-center justify-center p-4">
          <form onSubmit={handleUploadMaterial} className="campus-card w-full max-w-lg p-5 space-y-3">
            <h3 className="text-[18px] font-bold">Upload Classroom Material</h3>
            {matError && (
              <div className="rounded-md bg-[#FA383E]/15 text-[#FA383E] px-3 py-2 text-[13px] font-medium">
                {matError}
              </div>
            )}
            <input
              required
              value={matForm.title}
              onChange={(e) => setMatForm((m) => ({ ...m, title: e.target.value }))}
              placeholder="Material Title *"
              className="campus-input w-full rounded-md px-3 py-2 text-[14px]"
            />
            <select
              value={matForm.materialType}
              onChange={(e) => setMatForm((m) => ({ ...m, materialType: e.target.value }))}
              className="campus-input w-full rounded-md px-3 py-2 text-[14px]"
            >
              <option value="pdf">PDF Notes</option>
              <option value="doc">DOC / DOCX</option>
              <option value="handwritten_photos">Handwritten Photos</option>
              <option value="link">Learning Link</option>
            </select>
            <textarea
              rows={2}
              value={matForm.description}
              onChange={(e) => setMatForm((m) => ({ ...m, description: e.target.value }))}
              placeholder="Description or notes summary"
              className="campus-input w-full rounded-md px-3 py-2 text-[14px]"
            />
            <div className="space-y-1">
              <input
                type="file"
                multiple
                accept=".pdf,.doc,.docx,.ppt,.pptx,.txt,.md,image/jpeg,image/png,image/webp"
                onChange={(e) => {
                  setMatError('');
                  setMatFiles(Array.from(e.target.files || []));
                }}
                className="text-[13px]"
              />
              <p className="text-[11px] text-[var(--text-secondary)]">Up to 50 MB per file (PDF, DOCX, PPTX, images)</p>
            </div>
            {isClassStaff && (
              <label className="flex items-center gap-2 text-[13px]">
                <input
                  type="checkbox"
                  checked={matForm.isTeacherOnly}
                  onChange={(e) => setMatForm((m) => ({ ...m, isTeacherOnly: e.target.checked }))}
                />
                <span>Teacher-only material (hidden from students &amp; student RAG)</span>
              </label>
            )}
            {matUploading && matUploadProgress && (
              <div className="rounded-md bg-[#E7F3FF] dark:bg-[#263951] px-3 py-2 text-[12px] space-y-1">
                <div className="flex items-center justify-between font-medium text-[#1877F2]">
                  <span className="truncate">
                    Uploading {matUploadProgress.current}/{matUploadProgress.total}: {matUploadProgress.fileName}
                  </span>
                  <span className="shrink-0 ml-2">{matUploadProgress.percent}%</span>
                </div>
                <div className="w-full h-1.5 rounded-full bg-black/10 dark:bg-white/10 overflow-hidden">
                  <div
                    className="h-full bg-[#1877F2] transition-all duration-150"
                    style={{ width: `${matUploadProgress.percent}%` }}
                  />
                </div>
              </div>
            )}
            <div className="flex justify-end gap-2">
              <button
                type="button"
                disabled={matUploading}
                onClick={() => {
                  setMatOpen(false);
                  setMatError('');
                }}
                className="campus-btn-secondary px-4 py-2 text-[13px]"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={matUploading}
                className="campus-btn-primary px-4 py-2 text-[13px] disabled:opacity-60"
              >
                {matUploading ? 'Uploading...' : 'Save Material'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Create Assignment Modal */}
      {assnOpen && (
        <div className="fixed inset-0 z-50 bg-black/60 flex items-center justify-center p-4">
          <form onSubmit={handleCreateAssignment} className="campus-card w-full max-w-md p-5 space-y-3">
            <h3 className="text-[18px] font-bold">Create Assignment</h3>
            <input
              required
              value={assnForm.title}
              onChange={(e) => setAssnForm((a) => ({ ...a, title: e.target.value }))}
              placeholder="Assignment Title *"
              className="campus-input w-full rounded-md px-3 py-2 text-[14px]"
            />
            <textarea
              rows={3}
              value={assnForm.instructions}
              onChange={(e) => setAssnForm((a) => ({ ...a, instructions: e.target.value }))}
              placeholder="Instructions"
              className="campus-input w-full rounded-md px-3 py-2 text-[14px]"
            />
            <div className="grid grid-cols-2 gap-2">
              <input
                type="datetime-local"
                value={assnForm.dueDate}
                onChange={(e) => setAssnForm((a) => ({ ...a, dueDate: e.target.value }))}
                className="campus-input rounded-md px-3 py-2 text-[13px]"
              />
              <input
                type="number"
                min={1}
                value={assnForm.maxMarks}
                onChange={(e) => setAssnForm((a) => ({ ...a, maxMarks: e.target.value }))}
                placeholder="Max Marks"
                className="campus-input rounded-md px-3 py-2 text-[13px]"
              />
            </div>
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setAssnOpen(false)} className="campus-btn-secondary px-4 py-2 text-[13px]">
                Cancel
              </button>
              <button type="submit" className="campus-btn-primary px-4 py-2 text-[13px]">
                Publish Assignment
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Student Submit Assignment Modal */}
      {submitModalAssn && (
        <div className="fixed inset-0 z-50 bg-black/60 flex items-center justify-center p-4">
          <form onSubmit={handleSubmitAssignment} className="campus-card w-full max-w-md p-5 space-y-3">
            <h3 className="text-[17px] font-bold">Submit: {submitModalAssn.title}</h3>
            {submitError && (
              <div className="rounded-md bg-[#FA383E]/15 text-[#FA383E] px-3 py-2 text-[13px] font-medium">
                {submitError}
              </div>
            )}
            <textarea
              rows={3}
              value={submitNotes}
              onChange={(e) => setSubmitNotes(e.target.value)}
              placeholder="Submission notes..."
              className="campus-input w-full rounded-md px-3 py-2 text-[14px]"
            />
            <div className="space-y-1">
              <input
                type="file"
                required
                multiple
                accept=".pdf,.doc,.docx,image/*"
                onChange={(e) => {
                  setSubmitError('');
                  setSubmitFiles(Array.from(e.target.files || []));
                }}
                className="text-[13px]"
              />
              <p className="text-[11px] text-[var(--text-secondary)]">Up to 50 MB per file</p>
            </div>
            {submitUploading && submitUploadProgress && (
              <div className="rounded-md bg-[#E7F3FF] dark:bg-[#263951] px-3 py-2 text-[12px] space-y-1">
                <div className="flex items-center justify-between font-medium text-[#1877F2]">
                  <span className="truncate">
                    Uploading {submitUploadProgress.current}/{submitUploadProgress.total}: {submitUploadProgress.fileName}
                  </span>
                  <span className="shrink-0 ml-2">{submitUploadProgress.percent}%</span>
                </div>
                <div className="w-full h-1.5 rounded-full bg-black/10 dark:bg-white/10 overflow-hidden">
                  <div
                    className="h-full bg-[#1877F2] transition-all duration-150"
                    style={{ width: `${submitUploadProgress.percent}%` }}
                  />
                </div>
              </div>
            )}
            <div className="flex justify-end gap-2">
              <button
                type="button"
                disabled={submitUploading}
                onClick={() => {
                  setSubmitModalAssn(null);
                  setSubmitError('');
                }}
                className="campus-btn-secondary px-4 py-2 text-[13px]"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={submitUploading}
                className="campus-btn-primary px-4 py-2 text-[13px] disabled:opacity-60"
              >
                {submitUploading ? 'Uploading...' : 'Submit Assignment'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Teacher Grading Modal */}
      {gradingAssn && (
        <div className="fixed inset-0 z-50 bg-black/60 flex items-center justify-center p-4">
          <div className="campus-card w-full max-w-2xl max-h-[85vh] flex flex-col overflow-hidden">
            <div className="flex justify-between items-center p-4 border-b campus-divider">
              <h3 className="font-bold">Submissions: {gradingAssn.title}</h3>
              <button onClick={() => setGradingAssn(null)} className="text-[#1877F2] font-semibold">
                Close
              </button>
            </div>
            <div className="p-4 overflow-y-auto space-y-3">
              {submissionsList.length === 0 ? (
                <p className="text-[var(--text-secondary)]">No submissions yet.</p>
              ) : (
                submissionsList.map((s) => (
                  <div key={s.id} className="p-3 rounded-lg border campus-divider space-y-2 text-[13px]">
                    <div className="flex justify-between font-semibold">
                      <span>{s.student_name} (@{s.student_username})</span>
                      <span className="uppercase text-[#1877F2]">{s.status}</span>
                    </div>
                    <p>{s.notes}</p>
                    <div className="grid grid-cols-1 sm:grid-cols-[110px_1fr_auto] gap-2 items-center">
                      <input
                        type="number"
                        min={0}
                        max={gradingAssn.max_marks}
                        placeholder={`/${gradingAssn.max_marks}`}
                        value={gradeInputs[s.id]?.marks ?? s.marks_obtained ?? ''}
                        onChange={(e) =>
                          setGradeInputs((g) => ({
                            ...g,
                            [s.id]: { ...(g[s.id] || {}), marks: e.target.value },
                          }))
                        }
                        className="campus-input rounded px-2.5 py-1.5"
                      />
                      <input
                        type="text"
                        placeholder="Feedback"
                        value={gradeInputs[s.id]?.feedback ?? s.feedback ?? ''}
                        onChange={(e) =>
                          setGradeInputs((g) => ({
                            ...g,
                            [s.id]: { ...(g[s.id] || {}), feedback: e.target.value },
                          }))
                        }
                        className="campus-input rounded px-2.5 py-1.5"
                      />
                      <button
                        onClick={() => handleGrade(s.id)}
                        className="campus-btn-primary px-3 py-1.5 text-[12px]"
                      >
                        Return Grade
                      </button>
                    </div>
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      )}

      {/* Classroom AI Modal */}
      {aiOpen && (
        <div className="fixed inset-0 z-50 bg-black/60 flex items-center justify-center p-4">
          <div className="campus-card w-full max-w-2xl max-h-[88vh] flex flex-col overflow-hidden border border-[#7C3AED]/40">
            <div className="flex items-center justify-between px-4 py-3 bg-[#F3E8FF] dark:bg-[#7C3AED]/20 border-b campus-divider">
              <div className="flex items-center gap-2 font-bold text-[#7C3AED]">
                <Sparkles className="w-5 h-5" />
                <span>Classroom AI Assistant</span>
              </div>
              <button onClick={() => setAiOpen(false)} className="text-[13px] font-semibold">
                Close
              </button>
            </div>
            <form onSubmit={handleRunClassroomAI} className="p-4 space-y-3 overflow-y-auto">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <select
                  value={aiAction}
                  onChange={(e) => setAiAction(e.target.value)}
                  className="campus-input flex-1 min-w-[200px] rounded-md px-3 py-2 text-[13px]"
                >
                  <option value="ask_notes">Ask Classroom Notes (RAG)</option>
                  <option value="summarize">Summarize Chapter / Notes</option>
                  <option value="explain">Explain Difficult Topic</option>
                  <option value="revision_notes">Generate Revision Notes</option>
                  <option value="mcq">Generate Practice MCQs</option>
                  <option value="exam_prep">Exam Preparation Guide</option>
                  {isClassStaff && (
                    <>
                      <option value="lesson_plan">Teacher: Generate Lesson Plan</option>
                      <option value="answer_key">Teacher: Generate Answer Key</option>
                      <option value="draft_assignment">Teacher: Draft Assignment</option>
                      <option value="grading_rubric">Teacher: Grading Rubric</option>
                      <option value="draft_announcement">Teacher: Draft Announcement</option>
                    </>
                  )}
                </select>
                <div className="flex items-center gap-2 text-[12px]">
                  {(() => {
                    const activeProv = aiProviders.find((p) => p.isDefault) || aiProviders[0];
                    return (
                      <span className="px-2.5 py-1 rounded-full bg-[#F3E8FF] dark:bg-[#7C3AED]/20 text-[#7C3AED] font-semibold">
                        {activeProv
                          ? `Profile AI: ${activeProv.providerName}`
                          : 'Default AI'}
                      </span>
                    );
                  })()}
                  <Link
                    to="/profile?tab=settings&sub=ai"
                    onClick={() => setAiOpen(false)}
                    className="text-[#1877F2] font-semibold hover:underline"
                  >
                    Change Key in Profile
                  </Link>
                </div>
              </div>
              <textarea
                rows={3}
                required
                value={aiPrompt}
                onChange={(e) => setAiPrompt(e.target.value)}
                placeholder="Ask a question about classroom materials or enter a topic..."
                className="campus-input w-full rounded-md px-3 py-2 text-[14px]"
              />
              <button
                type="submit"
                disabled={aiLoading}
                className="bg-[#7C3AED] hover:bg-[#6D28D9] text-white font-semibold rounded-md px-4 py-2 text-[14px]"
              >
                {aiLoading ? 'Generating with Classroom RAG...' : 'Run Classroom AI'}
              </button>

              {aiResponse && (
                <div className="rounded-lg bg-[#F3E8FF]/60 dark:bg-[#7C3AED]/15 p-4 space-y-2 text-[14px] min-w-0 max-w-full overflow-x-hidden">
                  {aiResponse.error ? (
                    <p className="text-[#FA383E] font-medium">{aiResponse.error}</p>
                  ) : (
                    <>
                      {aiResponse.requiresTeacherReview && (
                        <p className="text-[12px] font-semibold text-[#7C3AED]">
                          Draft for Teacher Review: review and edit before publishing to students.
                        </p>
                      )}
                      <AIMarkdown content={aiResponse.text} />
                      {aiResponse.citations?.length > 0 && (
                        <div className="pt-2 border-t campus-divider text-[12px] text-[var(--text-secondary)]">
                          Sources: {aiResponse.citations.map((c) => `[${c.index}] ${c.sectionTitle}`).join(' • ')}
                        </div>
                      )}
                    </>
                  )}
                </div>
              )}
            </form>
          </div>
        </div>
      )}

      <PdfViewerModal
        isOpen={Boolean(pdfPreview)}
        onClose={() => setPdfPreview(null)}
        fileKey={pdfPreview?.file_key}
        fileName={pdfPreview?.file_name}
      />
      <DocPreviewModal
        isOpen={Boolean(docPreview)}
        onClose={() => setDocPreview(null)}
        fileKey={docPreview?.file_key}
        fileName={docPreview?.file_name}
      />

      {deleteTarget && (
        <div className="fixed inset-0 z-50 bg-black/60 flex items-center justify-center p-4">
          <div className="campus-card w-full max-w-md p-5 space-y-4">
            <h3 className="text-[18px] font-bold text-[#FA383E]">
              Delete {deleteTarget.type === 'classroom' ? 'Classroom' : 'Community'}?
            </h3>
            <p className="text-[14px] text-[var(--text-secondary)]">
              Are you sure you want to permanently delete{' '}
              <span className="font-semibold text-[var(--text-primary)]">{deleteTarget.name}</span>? All
              related posts, messages, and materials will be removed.
            </p>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                disabled={deletingTarget}
                onClick={() => setDeleteTarget(null)}
                className="campus-btn-secondary px-4 py-2 text-[13px]"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={deletingTarget}
                onClick={handleConfirmDelete}
                className="bg-[#FA383E] hover:bg-[#e02d33] text-white px-4 py-2 rounded-md text-[13px] font-semibold disabled:opacity-60"
              >
                {deletingTarget ? 'Deleting...' : 'Delete Permanently'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
