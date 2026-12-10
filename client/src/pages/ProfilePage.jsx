import React, { useEffect, useState } from 'react';
import { useLocation, useNavigate, useParams } from 'react-router-dom';
import {
  Award,
  Briefcase,
  Camera,
  CheckCircle2,
  Download,
  ExternalLink,
  FileText,
  Globe,
  KeyRound,
  Lock,
  MessageSquare,
  Pencil,
  Plus,
  Settings,
  ShieldAlert,
  Sparkles,
  Trash2,
  UserCheck,
  UserPlus,
  XCircle,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext.jsx';
import { apiRequest, getSignedFileUrl, uploadFile } from '../services/api.js';
import { Avatar, useSignedUrl } from '../components/common/Avatar.jsx';
import { TeacherBadge } from '../components/common/TeacherBadge.jsx';
import { PostCard } from '../components/feed/PostCard.jsx';
import { PdfViewerModal } from '../components/documents/PdfViewerModal.jsx';
import { DocPreviewModal } from '../components/documents/DocPreviewModal.jsx';
import { formatBytes, formatRelativeTime, triggerBrowserDownload } from '../utils/formatters.js';

export function ProfilePage() {
  const { id } = useParams();
  const location = useLocation();
  const { user, refreshProfile } = useAuth();
  const navigate = useNavigate();

  const isOwnProfile = !id || id === user?.id || id === user?.username;
  const targetIdentifier = isOwnProfile ? user?.id : id;

  const queryParams = new URLSearchParams(location.search);
  const initialTab = queryParams.get('tab') || 'posts';
  const initialSub = queryParams.get('sub') || 'edit';

  const [profile, setProfile] = useState(null);
  const [posts, setPosts] = useState([]);
  const [savedPosts, setSavedPosts] = useState([]);
  const [downloadedNotes, setDownloadedNotes] = useState([]);
  const [downloadFilter, setDownloadFilter] = useState('pdf');
  const [tab, setTab] = useState(initialTab);
  const [settingsSubTab, setSettingsSubTab] = useState(initialSub);
  const [loading, setLoading] = useState(true);
  const [listModal, setListModal] = useState(null);
  const [followList, setFollowList] = useState([]);
  const [pdfPreview, setPdfPreview] = useState(null);
  const [docPreview, setDocPreview] = useState(null);

  // Edit profile form
  const [editForm, setEditForm] = useState({
    fullName: '',
    bio: '',
    profession: '',
    college: '',
    university: '',
    course: '',
    branch: '',
    semester: '',
  });
  const [certifications, setCertifications] = useState([]);
  const [newCert, setNewCert] = useState({
    title: '',
    issuer: '',
    issueDate: '',
    credentialUrl: '',
  });
  const [privacyForm, setPrivacyForm] = useState({
    profileVisibility: 'public',
    allowMessagesFrom: 'everyone',
    showOnlineStatus: true,
  });
  const [notifForm, setNotifForm] = useState({
    follows: true,
    likes: true,
    comments: true,
    messages: true,
    classrooms: true,
    communities: true,
    assignments: true,
  });
  const [pwdForm, setPwdForm] = useState({ currentPassword: '', newPassword: '' });
  const [blockedUsers, setBlockedUsers] = useState([]);
  const [settingsMsg, setSettingsMsg] = useState('');

  // BYOK AI Providers
  const [aiCatalog, setAiCatalog] = useState({ providers: [], modelsByProvider: {}, platformAi: {} });
  const [aiProviders, setAiProviders] = useState([]);
  const [aiUsage, setAiUsage] = useState([]);
  const [newProvider, setNewProvider] = useState({
    providerType: 'gemini',
    providerName: 'My Personal AI',
    apiKey: '',
    baseUrl: '',
    defaultModel: 'gemini-2.5-flash',
    isDefault: true,
  });
  const [editingProviderId, setEditingProviderId] = useState(null);
  const [editProviderForm, setEditProviderForm] = useState({
    providerName: '',
    apiKey: '',
    baseUrl: '',
    defaultModel: '',
  });
  const [testResult, setTestResult] = useState(null);
  const [testingKey, setTestingKey] = useState(false);

  // Admin panel state
  const isAdmin = user?.roles?.includes('platform_admin');
  const [adminUsers, setAdminUsers] = useState([]);
  const [adminReports, setAdminReports] = useState([]);

  const coverUrl = useSignedUrl(profile?.coverKey);

  const loadProfileData = async () => {
    if (!targetIdentifier) return;
    setLoading(true);
    try {
      const [profRes, postsRes] = await Promise.all([
        apiRequest(`/users/${targetIdentifier}`),
        apiRequest(`/profile/${targetIdentifier}/posts`),
      ]);
      setProfile(profRes.profile);
      setPosts(postsRes.posts || []);

      if (isOwnProfile && user) {
        setEditForm({
          fullName: user.fullName || '',
          bio: user.bio || '',
          profession: user.profession || '',
          college: user.college || '',
          university: user.university || '',
          course: user.course || '',
          branch: user.branch || '',
          semester: user.semester || '',
        });
        setCertifications(Array.isArray(user.certifications) ? user.certifications : []);
        setPrivacyForm(user.privacySettings || { profileVisibility: 'public', allowMessagesFrom: 'everyone', showOnlineStatus: true });
        setNotifForm(user.notificationSettings || {});
      }
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    const qp = new URLSearchParams(location.search);
    const t = qp.get('tab');
    const sub = qp.get('sub');
    if (t) setTab(t);
    if (sub) setSettingsSubTab(sub);
  }, [location.search]);

  useEffect(() => {
    loadProfileData();
  }, [targetIdentifier, user?.id]);

  const loadSaved = async () => {
    const res = await apiRequest('/profile/saved');
    setSavedPosts(res.posts || []);
  };

  const loadDownloadedNotes = async () => {
    const res = await apiRequest('/profile/downloads');
    setDownloadedNotes(res.downloads || []);
  };

  const loadAIProviders = async () => {
    const [cat, mine] = await Promise.all([
      apiRequest('/ai/providers/catalog'),
      apiRequest('/ai/providers'),
    ]);
    setAiCatalog(cat);
    setAiProviders(mine.providers || []);
    setAiUsage(mine.usage || []);
  };

  const loadBlocked = async () => {
    const res = await apiRequest('/profile/blocked');
    setBlockedUsers(res.users || []);
  };

  const loadAdminData = async () => {
    if (!isAdmin) return;
    const [uRes, rRes] = await Promise.all([
      apiRequest('/admin/users'),
      apiRequest('/admin/reports?status=all'),
    ]);
    setAdminUsers(uRes.users || []);
    setAdminReports(rRes.reports || []);
  };

  useEffect(() => {
    if (tab === 'saved' && isOwnProfile) loadSaved();
    if (tab === 'downloads' && isOwnProfile) loadDownloadedNotes();
    if (tab === 'settings' && isOwnProfile) {
      if (settingsSubTab === 'ai') loadAIProviders();
      if (settingsSubTab === 'privacy') loadBlocked();
      if (settingsSubTab === 'admin') loadAdminData();
    }
  }, [tab, settingsSubTab, isOwnProfile]);

  const handleFollowToggle = async () => {
    if (!profile) return;
    if (profile.isFollowing) {
      await apiRequest(`/users/${profile.id}/follow`, { method: 'DELETE' });
      setProfile((p) => ({ ...p, isFollowing: false, followersCount: Math.max(0, p.followersCount - 1) }));
    } else {
      await apiRequest(`/users/${profile.id}/follow`, { method: 'POST' });
      setProfile((p) => ({ ...p, isFollowing: true, followersCount: p.followersCount + 1 }));
    }
  };

  const handleMessageUser = async () => {
    const res = await apiRequest('/conversations', {
      method: 'POST',
      body: { recipientId: profile.id },
    });
    navigate(`/chat?conv=${res.conversation.id}`);
  };

  const handleAvatarOrCoverUpload = async (file, field) => {
    if (!file) return;
    const uploaded = await uploadFile(file, {
      category: 'profile-images',
      visibility: 'public',
    });
    await apiRequest('/profile/me', {
      method: 'PATCH',
      body: { [field]: uploaded.fileKey },
    });
    await refreshProfile();
    loadProfileData();
  };

  const openFollowModal = async (kind) => {
    const res = await apiRequest(`/profile/${profile.id}/${kind}`);
    setFollowList(res.users || []);
    setListModal(kind);
  };

  const saveEditProfile = async (e) => {
    e.preventDefault();
    await apiRequest('/profile/me', {
      method: 'PATCH',
      body: { ...editForm, certifications, privacySettings: privacyForm },
    });
    await refreshProfile();
    loadProfileData();
    setSettingsMsg('Profile updated successfully.');
  };

  const handleAddCertification = async () => {
    if (!newCert.title.trim()) return;
    const item = {
      id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      title: newCert.title.trim(),
      issuer: newCert.issuer.trim(),
      issueDate: newCert.issueDate.trim(),
      credentialUrl: newCert.credentialUrl.trim(),
    };
    const nextList = [...certifications, item];
    setCertifications(nextList);
    setNewCert({ title: '', issuer: '', issueDate: '', credentialUrl: '' });
    await apiRequest('/profile/me', { method: 'PATCH', body: { certifications: nextList } });
    await refreshProfile();
    loadProfileData();
    setSettingsMsg('Certification added to your profile.');
  };

  const handleRemoveCertification = async (certId) => {
    const nextList = certifications.filter((c) => c.id !== certId);
    setCertifications(nextList);
    await apiRequest('/profile/me', { method: 'PATCH', body: { certifications: nextList } });
    await refreshProfile();
    loadProfileData();
    setSettingsMsg('Certification removed.');
  };

  const handleUpdateSavedProvider = async (e, provId) => {
    e.preventDefault();
    setTestResult(null);
    try {
      const body = {
        providerName: editProviderForm.providerName,
        defaultModel: editProviderForm.defaultModel,
        ...(editProviderForm.baseUrl ? { baseUrl: editProviderForm.baseUrl } : {}),
        ...(editProviderForm.apiKey.trim() ? { apiKey: editProviderForm.apiKey.trim() } : {}),
      };
      await apiRequest(`/ai/providers/${provId}`, { method: 'PATCH', body });
      setEditingProviderId(null);
      setEditProviderForm({ providerName: '', apiKey: '', baseUrl: '', defaultModel: '' });
      setTestResult({ ok: true, msg: 'API key & provider configuration updated across all AI features.' });
      loadAIProviders();
    } catch (err) {
      setTestResult({ ok: false, msg: err.message });
    }
  };

  const savePrivacyAndNotifs = async (e) => {
    e.preventDefault();
    await apiRequest('/profile/me', {
      method: 'PATCH',
      body: { privacySettings: privacyForm, notificationSettings: notifForm },
    });
    await refreshProfile();
    setSettingsMsg('Privacy & notification settings saved.');
  };

  const handlePasswordChange = async (e) => {
    e.preventDefault();
    await apiRequest('/profile/change-password', { method: 'POST', body: pwdForm });
    setPwdForm({ currentPassword: '', newPassword: '' });
    setSettingsMsg('Password changed successfully.');
  };

  const handleTestDraftKey = async () => {
    setTestingKey(true);
    setTestResult(null);
    try {
      const res = await apiRequest('/ai/providers/test-draft', {
        method: 'POST',
        body: newProvider,
      });
      setTestResult({ ok: true, msg: `Connected cleanly to ${res.result?.model || newProvider.defaultModel}` });
    } catch (err) {
      setTestResult({ ok: false, msg: err.message });
    } finally {
      setTestingKey(false);
    }
  };

  const handleSaveAIProvider = async (e) => {
    e.preventDefault();
    try {
      await apiRequest('/ai/providers', { method: 'POST', body: newProvider });
      setNewProvider((p) => ({ ...p, apiKey: '' }));
      setTestResult({ ok: true, msg: 'API key encrypted and saved on the server.' });
      loadAIProviders();
    } catch (err) {
      setTestResult({ ok: false, msg: err.message });
    }
  };

  const handleTestSavedProvider = async (provId) => {
    setTestResult(null);
    try {
      const res = await apiRequest(`/ai/providers/${provId}/test`, { method: 'POST' });
      setTestResult({ ok: true, msg: `Verified connection (${res.result?.model})` });
      loadAIProviders();
    } catch (err) {
      setTestResult({ ok: false, msg: err.message });
      loadAIProviders();
    }
  };

  const handleToggleProviderEnabled = async (prov) => {
    await apiRequest(`/ai/providers/${prov.id}`, {
      method: 'PATCH',
      body: { isEnabled: !prov.isEnabled },
    });
    loadAIProviders();
  };

  const handleSetDefaultProvider = async (provId) => {
    await apiRequest(`/ai/providers/${provId}/default`, { method: 'PATCH' });
    loadAIProviders();
  };

  const handleDeleteProvider = async (provId) => {
    await apiRequest(`/ai/providers/${provId}`, { method: 'DELETE' });
    loadAIProviders();
  };

  const handleToggleTeacherBadge = async (u) => {
    await apiRequest(`/admin/users/${u.id}/teacher-badge`, {
      method: 'PATCH',
      body: { isTeacher: !u.is_teacher },
    });
    loadAdminData();
  };

  const handleResolveReport = async (repId, action) => {
    await apiRequest(`/admin/reports/${repId}`, {
      method: 'PATCH',
      body: { status: 'resolved', action },
    });
    loadAdminData();
  };

  if (loading || !profile) {
    return (
      <div className="max-w-4xl mx-auto p-4">
        <div className="campus-card p-8 text-center text-[var(--text-secondary)]">Loading profile...</div>
      </div>
    );
  }

  return (
    <div className="max-w-4xl mx-auto px-2 sm:px-4 py-4 space-y-4">
      {/* Profile Header Card */}
      <div className="campus-card overflow-hidden">
        {/* Cover Image */}
        <div className="relative h-40 sm:h-52 bg-gradient-to-r from-[#1877F2] to-[#7C3AED]">
          {coverUrl && <img src={coverUrl} alt="Cover" className="w-full h-full object-cover" />}
        </div>

        {/* Profile Info */}
        <div className="px-4 sm:px-6 pb-5">
          <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 -mt-12 sm:-mt-14 mb-4">
            <div className="relative w-fit">
              <Avatar
                name={profile.fullName}
                srcKey={profile.avatarKey}
                size={104}
                className="ring-4 ring-[var(--bg-surface)]"
              />
            </div>

            {!isOwnProfile ? (
              <div className="flex items-center gap-2">
                <button
                  onClick={handleFollowToggle}
                  className={`px-4 py-2 text-[14px] flex items-center gap-1.5 rounded-md font-semibold ${
                    profile.isFollowing ? 'campus-btn-secondary' : 'campus-btn-primary'
                  }`}
                >
                  {profile.isFollowing ? <UserCheck className="w-4 h-4" /> : <UserPlus className="w-4 h-4" />}
                  {profile.isFollowing ? 'Following' : 'Follow'}
                </button>
                <button
                  onClick={handleMessageUser}
                  className="campus-btn-secondary px-4 py-2 text-[14px] flex items-center gap-1.5"
                >
                  <MessageSquare className="w-4 h-4" /> Message
                </button>
              </div>
            ) : (
              <button
                onClick={() => {
                  setTab('settings');
                  setSettingsSubTab('edit');
                }}
                className="campus-btn-secondary px-4 py-2 rounded-md font-semibold text-[14px] flex items-center gap-1.5 w-fit"
              >
                <Settings className="w-4 h-4" /> Profile Settings
              </button>
            )}
          </div>

          <div className="space-y-1.5">
            <div className="flex items-center gap-2 flex-wrap">
              <h1 className="text-[22px] font-bold">{profile.fullName}</h1>
              <TeacherBadge isTeacher={profile.isTeacher} />
              {(isOwnProfile || profile.profileVisibility === 'private') && (
                <span className="inline-flex items-center gap-1 rounded-full bg-[var(--bg-input)] px-2.5 py-0.5 text-[11px] font-semibold text-[var(--text-secondary)]">
                  {profile.profileVisibility === 'private' ? (
                    <>
                      <Lock className="w-3 h-3" /> Private
                    </>
                  ) : profile.profileVisibility === 'followers' ? (
                    <>
                      <Lock className="w-3 h-3" /> Followers Only
                    </>
                  ) : (
                    <>
                      <Globe className="w-3 h-3" /> Public
                    </>
                  )}
                </span>
              )}
            </div>
            <p className="text-[14px] text-[var(--text-secondary)]">@{profile.username}</p>

            {profile.isPrivateToViewer ? (
              <div className="mt-3 rounded-lg border campus-divider bg-[var(--bg-input)] p-4 flex items-center gap-3">
                <Lock className="w-5 h-5 text-[var(--text-secondary)] shrink-0" />
                <div>
                  <p className="font-semibold text-[14px]">This profile is private</p>
                  <p className="text-[13px] text-[var(--text-secondary)]">
                    Profile details, certifications, and posts are hidden by the user&apos;s privacy settings.
                  </p>
                </div>
              </div>
            ) : (
              <>
                {profile.profession && (
                  <p className="text-[14px] font-semibold text-[#1877F2] flex items-center gap-1.5 pt-0.5">
                    <Briefcase className="w-4 h-4 shrink-0" />
                    <span>{profile.profession}</span>
                  </p>
                )}
                {profile.bio && <p className="text-[15px] pt-1">{profile.bio}</p>}

                <div className="flex flex-wrap gap-2 text-[13px] text-[var(--text-secondary)] pt-1">
                  {profile.college && <span>🏫 {profile.college}</span>}
                  {profile.university && <span>• {profile.university}</span>}
                  {profile.course && (
                    <span>
                      • {profile.course} {profile.branch ? `(${profile.branch})` : ''}
                    </span>
                  )}
                  {profile.semester && <span>• Semester {profile.semester}</span>}
                </div>

                {profile.certifications?.length > 0 && (
                  <div className="pt-2">
                    <p className="text-[12px] font-bold uppercase text-[var(--text-secondary)] mb-1.5 flex items-center gap-1">
                      <Award className="w-3.5 h-3.5 text-[#7C3AED]" /> Certifications
                    </p>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                      {profile.certifications.map((cert, idx) => (
                        <div
                          key={cert.id || idx}
                          className="rounded-lg border campus-divider bg-[var(--bg-page)] px-3 py-2 flex items-start justify-between gap-2"
                        >
                          <div className="min-w-0">
                            <p className="font-semibold text-[13px] truncate">{cert.title}</p>
                            <p className="text-[12px] text-[var(--text-secondary)] truncate">
                              {[cert.issuer, cert.issueDate].filter(Boolean).join(' • ') || 'Verified Credential'}
                            </p>
                          </div>
                          {cert.credentialUrl && (
                            <a
                              href={cert.credentialUrl}
                              target="_blank"
                              rel="noreferrer"
                              className="text-[#1877F2] hover:underline shrink-0 p-1"
                              title="View credential"
                            >
                              <ExternalLink className="w-3.5 h-3.5" />
                            </a>
                          )}
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </>
            )}

            <div className="flex items-center gap-5 pt-2 text-[14px]">
              <span>
                <strong>{profile.postsCount}</strong> posts
              </span>
              <button onClick={() => openFollowModal('followers')} className="hover:underline">
                <strong>{profile.followersCount}</strong> followers
              </button>
              <button onClick={() => openFollowModal('following')} className="hover:underline">
                <strong>{profile.followingCount}</strong> following
              </button>
            </div>
          </div>

          {/* Profile Navigation Tabs */}
          <div className="flex gap-1 border-t campus-divider mt-4 pt-2 overflow-x-auto">
            {[
              { id: 'posts', label: 'Posts' },
              ...(isOwnProfile
                ? [
                    { id: 'saved', label: 'Saved Posts' },
                    { id: 'downloads', label: 'Downloaded PDFs' },
                    { id: 'settings', label: 'Settings' },
                  ]
                : []),
            ].map((t) => (
              <button
                key={t.id}
                onClick={() => setTab(t.id)}
                className={`px-4 py-2 text-[14px] font-semibold border-b-2 transition-colors whitespace-nowrap ${
                  tab === t.id
                    ? 'border-[#1877F2] text-[#1877F2]'
                    : 'border-transparent text-[var(--text-secondary)]'
                }`}
              >
                {t.label}
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* Tab Content */}
      {tab === 'posts' && (
        <div className="space-y-4 max-w-[680px] mx-auto">
          {posts.length === 0 ? (
            <div className="campus-card p-8 text-center text-[var(--text-secondary)]">
              No shared posts visible yet.
            </div>
          ) : (
            posts.map((p) => (
              <PostCard
                key={p.id}
                post={p}
                onDeleted={(pid) => setPosts((prev) => prev.filter((item) => item.id !== pid))}
              />
            ))
          )}
        </div>
      )}

      {tab === 'saved' && isOwnProfile && (
        <div className="space-y-4 max-w-[680px] mx-auto">
          {savedPosts.length === 0 ? (
            <div className="campus-card p-8 text-center text-[var(--text-secondary)]">
              Bookmark posts in the Feed to access them quickly here.
            </div>
          ) : (
            savedPosts.map((p) => <PostCard key={p.id} post={p} />)
          )}
        </div>
      )}

      {tab === 'downloads' && isOwnProfile && (
        <div className="campus-card p-4 sm:p-6 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-[18px] font-bold flex items-center gap-2">
                <FileText className="w-5 h-5 text-[#1877F2]" /> Downloaded PDFs &amp; Study Notes
              </h2>
              <p className="text-[13px] text-[var(--text-secondary)]">
                Notes downloaded in CAMPUS are indexed automatically so you can analyze them with AI.
              </p>
            </div>
            <div className="flex items-center gap-1.5">
              <button
                onClick={() => setDownloadFilter('pdf')}
                className={`px-3 py-1.5 rounded-full text-[12px] font-semibold ${
                  downloadFilter === 'pdf'
                    ? 'bg-[#1877F2] text-white'
                    : 'bg-[var(--bg-input)] text-[var(--text-secondary)]'
                }`}
              >
                PDFs ({downloadedNotes.filter((d) => d.media_type === 'pdf' || d.file_name?.toLowerCase().endsWith('.pdf')).length})
              </button>
              <button
                onClick={() => setDownloadFilter('all')}
                className={`px-3 py-1.5 rounded-full text-[12px] font-semibold ${
                  downloadFilter === 'all'
                    ? 'bg-[#1877F2] text-white'
                    : 'bg-[var(--bg-input)] text-[var(--text-secondary)]'
                }`}
              >
                All Notes ({downloadedNotes.length})
              </button>
            </div>
          </div>

          {(() => {
            const visibleDownloads =
              downloadFilter === 'pdf'
                ? downloadedNotes.filter(
                    (d) => d.media_type === 'pdf' || d.file_name?.toLowerCase().endsWith('.pdf')
                  )
                : downloadedNotes;

            if (visibleDownloads.length === 0) {
              return (
                <div className="p-8 text-center text-[var(--text-secondary)] border border-dashed campus-divider rounded-lg">
                  No {downloadFilter === 'pdf' ? 'downloaded PDFs' : 'downloaded notes'} yet. Download notes from Feed or Classroom to access and analyze them here.
                </div>
              );
            }

            return (
              <div className="space-y-2.5">
                {visibleDownloads.map((item) => {
                  const isPdf = item.media_type === 'pdf' || item.file_name?.toLowerCase().endsWith('.pdf');
                  return (
                    <div
                      key={item.id}
                      className="rounded-lg border campus-divider p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                    >
                      <div className="flex items-start gap-3 min-w-0">
                        <div className="w-10 h-10 rounded-lg bg-[#E7F3FF] dark:bg-[#263951] text-[#1877F2] flex items-center justify-center shrink-0">
                          <FileText className="w-5 h-5" />
                        </div>
                        <div className="min-w-0">
                          <div className="flex items-center gap-2 flex-wrap">
                            <p className="font-semibold text-[14px] truncate">{item.file_name}</p>
                            {item.ai_indexed && (
                              <span className="rounded-full bg-[#F3E8FF] dark:bg-[#7C3AED]/20 text-[#7C3AED] px-2 py-0.5 text-[11px] font-semibold">
                                AI Ready
                              </span>
                            )}
                          </div>
                          <p className="text-[12px] text-[var(--text-secondary)] truncate">
                            {[
                              item.title !== item.file_name ? item.title : null,
                              item.subject || null,
                              item.source_kind === 'classroom_material' ? 'Classroom' : 'Feed Note',
                              item.file_size ? formatBytes(item.file_size) : null,
                              formatRelativeTime(item.downloaded_at),
                            ]
                              .filter(Boolean)
                              .join(' • ')}
                          </p>
                        </div>
                      </div>

                      <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                        <button
                          onClick={() =>
                            isPdf
                              ? setPdfPreview({ file_key: item.file_key, file_name: item.file_name })
                              : setDocPreview({ file_key: item.file_key, file_name: item.file_name })
                          }
                          className="campus-btn-secondary px-2.5 py-1.5 text-[12px] flex items-center gap-1"
                        >
                          <ExternalLink className="w-3.5 h-3.5" /> Preview
                        </button>
                        <button
                          onClick={async () => {
                            try {
                              const res = await getSignedFileUrl(item.file_key, { download: true });
                              triggerBrowserDownload(res.url, item.file_name);
                            } catch (err) {
                              setSettingsMsg(err.message);
                            }
                          }}
                          className="campus-btn-secondary px-2.5 py-1.5 text-[12px] flex items-center gap-1"
                        >
                          <Download className="w-3.5 h-3.5" /> Download
                        </button>
                        <button
                          onClick={() => navigate(`/chat?tab=ai&sourceId=${item.id}`)}
                          className="px-2.5 py-1.5 rounded-md bg-[#F3E8FF] dark:bg-[#7C3AED]/20 text-[#7C3AED] font-semibold text-[12px] flex items-center gap-1"
                        >
                          <Sparkles className="w-3.5 h-3.5" /> Analyze with AI
                        </button>
                        <button
                          onClick={async () => {
                            await apiRequest(`/profile/downloads/${item.id}`, { method: 'DELETE' });
                            loadDownloadedNotes();
                          }}
                          className="p-1.5 rounded text-[#FA383E] hover:bg-[var(--bg-input)]"
                          title="Remove from list"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            );
          })()}
        </div>
      )}

      {tab === 'settings' && isOwnProfile && (
        <div className="campus-card p-4 sm:p-6 space-y-5">
          {/* Settings Sub-tabs */}
          <div className="flex flex-wrap gap-2 border-b campus-divider pb-3">
            {[
              { id: 'edit', label: 'Edit Profile' },
              { id: 'ai', label: 'AI API Keys (BYOK)' },
              { id: 'privacy', label: 'Privacy & Notifications' },
              { id: 'password', label: 'Password' },
              ...(isAdmin ? [{ id: 'admin', label: 'Platform Admin' }] : []),
            ].map((st) => (
              <button
                key={st.id}
                onClick={() => {
                  setSettingsSubTab(st.id);
                  setSettingsMsg('');
                }}
                className={`px-3.5 py-1.5 rounded-full text-[13px] font-semibold flex items-center gap-1.5 ${
                  settingsSubTab === st.id
                    ? st.id === 'ai'
                      ? 'bg-[#7C3AED] text-white'
                      : 'bg-[#1877F2] text-white'
                    : 'bg-[var(--bg-input)] text-[var(--text-secondary)]'
                }`}
              >
                {st.id === 'ai' && <KeyRound className="w-3.5 h-3.5" />}
                {st.id === 'admin' && <ShieldAlert className="w-3.5 h-3.5" />}
                {st.label}
              </button>
            ))}
          </div>

          {settingsMsg && (
            <div className="rounded-md bg-[#42B72A]/15 text-[#42B72A] px-3 py-2 text-[13px] font-medium">
              {settingsMsg}
            </div>
          )}

          {settingsSubTab === 'edit' && (
            <div className="space-y-6 max-w-2xl">
              {/* Profile & Cover Photo Controls inside Settings */}
              <div className="rounded-lg border campus-divider p-4 space-y-3">
                <h3 className="font-bold text-[15px]">Profile &amp; Cover Photos</h3>
                <div className="flex flex-wrap gap-2.5">
                  <label className="campus-btn-secondary px-3.5 py-2 text-[13px] flex items-center gap-1.5 cursor-pointer">
                    <Camera className="w-4 h-4" /> Change Profile Photo
                    <input
                      type="file"
                      accept="image/jpeg,image/png,image/webp"
                      className="hidden"
                      onChange={(e) => handleAvatarOrCoverUpload(e.target.files?.[0], 'avatarKey')}
                    />
                  </label>
                  <label className="campus-btn-secondary px-3.5 py-2 text-[13px] flex items-center gap-1.5 cursor-pointer">
                    <Camera className="w-4 h-4" /> Change Cover Photo
                    <input
                      type="file"
                      accept="image/jpeg,image/png,image/webp"
                      className="hidden"
                      onChange={(e) => handleAvatarOrCoverUpload(e.target.files?.[0], 'coverKey')}
                    />
                  </label>
                </div>
              </div>

              <form onSubmit={saveEditProfile} className="space-y-3">
                <div>
                  <label className="block text-[13px] font-semibold mb-1">Full Name</label>
                  <input
                    type="text"
                    value={editForm.fullName}
                    onChange={(e) => setEditForm((f) => ({ ...f, fullName: e.target.value }))}
                    className="campus-input w-full rounded-md px-3 py-2 text-[14px]"
                  />
                </div>
                <div>
                  <label className="block text-[13px] font-semibold mb-1">Profession / Role</label>
                  <input
                    type="text"
                    value={editForm.profession}
                    onChange={(e) => setEditForm((f) => ({ ...f, profession: e.target.value }))}
                    placeholder="e.g., Software Developer, B.Tech CSE Student, Assistant Professor"
                    className="campus-input w-full rounded-md px-3 py-2 text-[14px]"
                  />
                </div>
                <div>
                  <label className="block text-[13px] font-semibold mb-1">Biography</label>
                  <textarea
                    rows={3}
                    value={editForm.bio}
                    onChange={(e) => setEditForm((f) => ({ ...f, bio: e.target.value }))}
                    className="campus-input w-full rounded-md px-3 py-2 text-[14px]"
                  />
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <input
                    type="text"
                    value={editForm.college}
                    onChange={(e) => setEditForm((f) => ({ ...f, college: e.target.value }))}
                    placeholder="College"
                    className="campus-input rounded-md px-3 py-2 text-[14px]"
                  />
                  <input
                    type="text"
                    value={editForm.university}
                    onChange={(e) => setEditForm((f) => ({ ...f, university: e.target.value }))}
                    placeholder="University"
                    className="campus-input rounded-md px-3 py-2 text-[14px]"
                  />
                  <input
                    type="text"
                    value={editForm.course}
                    onChange={(e) => setEditForm((f) => ({ ...f, course: e.target.value }))}
                    placeholder="Course"
                    className="campus-input rounded-md px-3 py-2 text-[14px]"
                  />
                  <input
                    type="text"
                    value={editForm.branch}
                    onChange={(e) => setEditForm((f) => ({ ...f, branch: e.target.value }))}
                    placeholder="Branch"
                    className="campus-input rounded-md px-3 py-2 text-[14px]"
                  />
                  <input
                    type="text"
                    value={editForm.semester}
                    onChange={(e) => setEditForm((f) => ({ ...f, semester: e.target.value }))}
                    placeholder="Semester"
                    className="campus-input rounded-md px-3 py-2 text-[14px]"
                  />
                  <div>
                    <select
                      value={privacyForm.profileVisibility}
                      onChange={(e) => setPrivacyForm((p) => ({ ...p, profileVisibility: e.target.value }))}
                      className="campus-input w-full rounded-md px-3 py-2 text-[14px]"
                      aria-label="Profile visibility"
                    >
                      <option value="public">Profile Visibility: Public</option>
                      <option value="private">Profile Visibility: Private</option>
                      <option value="followers">Profile Visibility: Followers Only</option>
                    </select>
                  </div>
                </div>
                <button type="submit" className="campus-btn-primary px-5 py-2 text-[14px]">
                  Save Profile Changes
                </button>
              </form>

              {/* Certifications Showcase Manager */}
              <div className="rounded-lg border campus-divider p-4 space-y-3">
                <h3 className="font-bold text-[15px] flex items-center gap-1.5">
                  <Award className="w-4 h-4 text-[#7C3AED]" /> Certifications
                </h3>
                <p className="text-[12px] text-[var(--text-secondary)]">
                  Add certifications to showcase on your profile.
                </p>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  <input
                    type="text"
                    value={newCert.title}
                    onChange={(e) => setNewCert((c) => ({ ...c, title: e.target.value }))}
                    placeholder="Certification Title *"
                    className="campus-input rounded-md px-3 py-2 text-[13px]"
                  />
                  <input
                    type="text"
                    value={newCert.issuer}
                    onChange={(e) => setNewCert((c) => ({ ...c, issuer: e.target.value }))}
                    placeholder="Issuing Organization (e.g., AWS, Coursera)"
                    className="campus-input rounded-md px-3 py-2 text-[13px]"
                  />
                  <input
                    type="text"
                    value={newCert.issueDate}
                    onChange={(e) => setNewCert((c) => ({ ...c, issueDate: e.target.value }))}
                    placeholder="Issue Date (e.g., May 2026)"
                    className="campus-input rounded-md px-3 py-2 text-[13px]"
                  />
                  <input
                    type="url"
                    value={newCert.credentialUrl}
                    onChange={(e) => setNewCert((c) => ({ ...c, credentialUrl: e.target.value }))}
                    placeholder="Credential URL (optional)"
                    className="campus-input rounded-md px-3 py-2 text-[13px]"
                  />
                </div>
                <button
                  type="button"
                  onClick={handleAddCertification}
                  disabled={!newCert.title.trim()}
                  className="campus-btn-secondary px-4 py-1.5 text-[13px] flex items-center gap-1 disabled:opacity-50"
                >
                  <Plus className="w-4 h-4" /> Add Certification
                </button>

                {certifications.length > 0 && (
                  <div className="space-y-2 pt-2">
                    {certifications.map((cert, idx) => (
                      <div
                        key={cert.id || idx}
                        className="flex items-center justify-between p-2.5 rounded-md bg-[var(--bg-input)] text-[13px]"
                      >
                        <div className="min-w-0">
                          <p className="font-semibold truncate">{cert.title}</p>
                          <p className="text-[12px] text-[var(--text-secondary)] truncate">
                            {[cert.issuer, cert.issueDate].filter(Boolean).join(' • ')}
                          </p>
                        </div>
                        <button
                          type="button"
                          onClick={() => handleRemoveCertification(cert.id)}
                          className="p-1.5 text-[#FA383E] hover:bg-[var(--bg-hover)] rounded"
                          title="Remove certification"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          )}

          {settingsSubTab === 'ai' && (
            <div className="space-y-6">
              <div className="rounded-lg bg-[#F3E8FF] dark:bg-[#7C3AED]/15 p-4 text-[13px] space-y-1.5">
                <p className="font-bold text-[#7C3AED] flex items-center gap-1.5 text-[14px]">
                  <Lock className="w-4 h-4" /> Bring Your Own AI API Key (BYOK) — Controlled Only Here
                </p>
                <p className="text-[var(--text-primary)]">
                  Your active default API key configured here is automatically used across all CAMPUS AI features (AI Study Assistant, Note Analysis, Quiz Generator, and Classroom AI). Keys are encrypted on the server with AES-256-GCM.
                </p>
                {(() => {
                  const activeProv = aiProviders.find((p) => p.isEnabled && p.isDefault) || aiProviders.find((p) => p.isEnabled);
                  return (
                    <p className="text-[12px] font-semibold text-[#7C3AED]">
                      Currently active for app AI:{' '}
                      {activeProv
                        ? `${activeProv.providerName} (${activeProv.defaultModel})`
                        : 'Default AI'}
                    </p>
                  );
                })()}
              </div>

              {testResult && (
                <div
                  className={`rounded-md px-3 py-2 text-[13px] font-medium flex items-center gap-2 ${
                    testResult.ok ? 'bg-[#42B72A]/15 text-[#42B72A]' : 'bg-[#FA383E]/15 text-[#FA383E]'
                  }`}
                >
                  {testResult.ok ? <CheckCircle2 className="w-4 h-4" /> : <XCircle className="w-4 h-4" />}
                  <span>{testResult.msg}</span>
                </div>
              )}

              {/* Add Provider Form */}
              <form onSubmit={handleSaveAIProvider} className="rounded-lg border campus-divider p-4 space-y-3">
                <h3 className="font-bold text-[16px] flex items-center gap-1.5">
                  <Plus className="w-4 h-4" /> Add AI Provider Configuration
                </h3>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-[12px] font-semibold mb-1">Provider Type</label>
                    <select
                      value={newProvider.providerType}
                      onChange={(e) => {
                        const pt = e.target.value;
                        const defaultModels = aiCatalog.modelsByProvider?.[pt] || [];
                        setNewProvider((prev) => ({
                          ...prev,
                          providerType: pt,
                          baseUrl:
                            pt === 'openai_compatible' && !prev.baseUrl
                              ? 'https://api.groq.com/openai/v1'
                              : pt !== 'openai_compatible' && pt !== 'custom'
                              ? ''
                              : prev.baseUrl,
                          defaultModel:
                            defaultModels[0]?.id ||
                            (pt === 'openai_compatible' ? 'llama-3.3-70b-versatile' : ''),
                        }));
                      }}
                      className="campus-input w-full rounded-md px-3 py-2 text-[14px]"
                    >
                      <option value="gemini">Google Gemini</option>
                      <option value="openai">OpenAI</option>
                      <option value="anthropic">Anthropic Claude</option>
                      <option value="openai_compatible">OpenAI-Compatible (Groq, OpenRouter, Together...)</option>
                      <option value="custom">Custom HTTPS AI Endpoint</option>
                    </select>
                  </div>
                  <div>
                    <label className="block text-[12px] font-semibold mb-1">Display Name</label>
                    <input
                      type="text"
                      required
                      value={newProvider.providerName}
                      onChange={(e) => setNewProvider((p) => ({ ...p, providerName: e.target.value }))}
                      placeholder="e.g., My OpenAI Key"
                      className="campus-input w-full rounded-md px-3 py-2 text-[14px]"
                    />
                  </div>
                </div>

                {(newProvider.providerType === 'openai_compatible' ||
                  newProvider.providerType === 'custom') && (
                  <div>
                    <label className="block text-[12px] font-semibold mb-1">
                      HTTPS Endpoint / Base URL *
                    </label>
                    <input
                      type="url"
                      required
                      value={newProvider.baseUrl}
                      onChange={(e) => setNewProvider((p) => ({ ...p, baseUrl: e.target.value }))}
                      placeholder="https://api.groq.com/openai/v1"
                      className="campus-input w-full rounded-md px-3 py-2 text-[14px]"
                    />
                  </div>
                )}

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-[12px] font-semibold mb-1">API Key *</label>
                    <input
                      type="password"
                      required
                      value={newProvider.apiKey}
                      onChange={(e) => setNewProvider((p) => ({ ...p, apiKey: e.target.value }))}
                      placeholder="Paste your secret API key"
                      className="campus-input w-full rounded-md px-3 py-2 text-[14px]"
                    />
                  </div>
                  <div>
                    <label className="block text-[12px] font-semibold mb-1">Default Model ID *</label>
                    <input
                      type="text"
                      required
                      value={newProvider.defaultModel}
                      onChange={(e) => setNewProvider((p) => ({ ...p, defaultModel: e.target.value }))}
                      placeholder="e.g., llama-3.3-70b-versatile or gpt-4o-mini"
                      list="known-models-list"
                      className="campus-input w-full rounded-md px-3 py-2 text-[14px]"
                    />
                    <datalist id="known-models-list">
                      {(aiCatalog.modelsByProvider?.[newProvider.providerType] || []).map((m) => (
                        <option key={m.id} value={m.id} />
                      ))}
                    </datalist>
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2 pt-1">
                  <button
                    type="button"
                    onClick={handleTestDraftKey}
                    disabled={testingKey || !newProvider.apiKey || !newProvider.defaultModel}
                    className="campus-btn-secondary px-4 py-2 text-[13px]"
                  >
                    {testingKey ? 'Testing...' : 'Test Connection'}
                  </button>
                  <button type="submit" className="campus-btn-primary px-4 py-2 text-[13px]">
                    Encrypt &amp; Save Configuration
                  </button>
                </div>
              </form>

              {/* Saved Configurations List */}
              <div className="space-y-2.5">
                <h3 className="font-bold text-[15px]">Saved AI Providers</h3>
                {aiProviders.length === 0 ? (
                  <p className="text-[13px] text-[var(--text-secondary)]">
                    No personal API keys configured yet.
                  </p>
                ) : (
                  aiProviders.map((prov) => (
                    <div
                      key={prov.id}
                      className="rounded-lg border campus-divider p-3.5 space-y-3"
                    >
                      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                        <div className="space-y-0.5">
                          <div className="flex items-center gap-2 flex-wrap">
                            <span className="font-semibold text-[15px]">{prov.providerName}</span>
                            <span className="rounded-full bg-[var(--bg-input)] px-2 py-0.5 text-[11px] font-semibold uppercase">
                              {prov.providerType}
                            </span>
                            {prov.isDefault && (
                              <span className="rounded-full bg-[#E7F3FF] text-[#1877F2] px-2 py-0.5 text-[11px] font-semibold">
                                Default
                              </span>
                            )}
                            <span
                              className={`rounded-full px-2 py-0.5 text-[11px] font-semibold ${
                                prov.connectionStatus === 'connected'
                                  ? 'bg-[#42B72A]/15 text-[#42B72A]'
                                  : prov.connectionStatus === 'failed'
                                  ? 'bg-[#FA383E]/15 text-[#FA383E]'
                                  : 'bg-[var(--bg-input)] text-[var(--text-secondary)]'
                              }`}
                            >
                              {prov.connectionStatus}
                            </span>
                          </div>
                          <p className="text-[12px] text-[var(--text-secondary)]">
                            Model: <code>{prov.defaultModel}</code> • Key: <code>{prov.keyMask}</code>
                          </p>
                          {prov.lastTestError && (
                            <p className="text-[12px] text-[#FA383E]">{prov.lastTestError}</p>
                          )}
                        </div>

                        <div className="flex flex-wrap items-center gap-1.5">
                          <button
                            onClick={() => {
                              if (editingProviderId === prov.id) {
                                setEditingProviderId(null);
                              } else {
                                setEditingProviderId(prov.id);
                                setEditProviderForm({
                                  providerName: prov.providerName,
                                  apiKey: '',
                                  baseUrl: prov.baseUrl || '',
                                  defaultModel: prov.defaultModel,
                                });
                              }
                            }}
                            className="campus-btn-secondary px-2.5 py-1 text-[12px] flex items-center gap-1"
                          >
                            <Pencil className="w-3 h-3" /> Change Key / Edit
                          </button>
                          <button
                            onClick={() => handleTestSavedProvider(prov.id)}
                            className="campus-btn-secondary px-2.5 py-1 text-[12px]"
                          >
                            Test
                          </button>
                          {!prov.isDefault && (
                            <button
                              onClick={() => handleSetDefaultProvider(prov.id)}
                              className="campus-btn-secondary px-2.5 py-1 text-[12px]"
                            >
                              Set Default
                            </button>
                          )}
                          <button
                            onClick={() => handleToggleProviderEnabled(prov)}
                            className="campus-btn-secondary px-2.5 py-1 text-[12px]"
                          >
                            {prov.isEnabled ? 'Disable' : 'Enable'}
                          </button>
                          <button
                            onClick={() => handleDeleteProvider(prov.id)}
                            className="p-1.5 rounded text-[#FA383E] hover:bg-[var(--bg-input)]"
                            title="Delete provider"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        </div>
                      </div>

                      {editingProviderId === prov.id && (
                        <form
                          onSubmit={(e) => handleUpdateSavedProvider(e, prov.id)}
                          className="border-t campus-divider pt-3 grid grid-cols-1 sm:grid-cols-2 gap-2.5"
                        >
                          <input
                            type="text"
                            required
                            value={editProviderForm.providerName}
                            onChange={(e) => setEditProviderForm((f) => ({ ...f, providerName: e.target.value }))}
                            placeholder="Display Name"
                            className="campus-input rounded-md px-3 py-1.5 text-[13px]"
                          />
                          <input
                            type="text"
                            required
                            value={editProviderForm.defaultModel}
                            onChange={(e) => setEditProviderForm((f) => ({ ...f, defaultModel: e.target.value }))}
                            placeholder="Model ID"
                            className="campus-input rounded-md px-3 py-1.5 text-[13px]"
                          />
                          <input
                            type="password"
                            value={editProviderForm.apiKey}
                            onChange={(e) => setEditProviderForm((f) => ({ ...f, apiKey: e.target.value }))}
                            placeholder="New API Key (leave blank to keep existing)"
                            className="campus-input rounded-md px-3 py-1.5 text-[13px]"
                          />
                          {(prov.providerType === 'openai_compatible' || prov.providerType === 'custom') && (
                            <input
                              type="url"
                              value={editProviderForm.baseUrl}
                              onChange={(e) => setEditProviderForm((f) => ({ ...f, baseUrl: e.target.value }))}
                              placeholder="HTTPS Base URL"
                              className="campus-input rounded-md px-3 py-1.5 text-[13px]"
                            />
                          )}
                          <div className="sm:col-span-2 flex justify-end gap-2">
                            <button
                              type="button"
                              onClick={() => setEditingProviderId(null)}
                              className="campus-btn-secondary px-3 py-1 text-[12px]"
                            >
                              Cancel
                            </button>
                            <button type="submit" className="campus-btn-primary px-3.5 py-1 text-[12px]">
                              Save Key Changes
                            </button>
                          </div>
                        </form>
                      )}
                    </div>
                  ))
                )}
              </div>

              {/* Token Usage Table */}
              {aiUsage.length > 0 && (
                <div className="space-y-2">
                  <h3 className="font-bold text-[15px]">AI Usage History</h3>
                  <div className="overflow-x-auto">
                    <table className="w-full text-[13px] text-left">
                      <thead className="border-b campus-divider text-[var(--text-secondary)]">
                        <tr>
                          <th className="py-2 pr-3">Mode</th>
                          <th className="py-2 pr-3">Provider / Model</th>
                          <th className="py-2 pr-3">Requests</th>
                          <th className="py-2 pr-3">Total Tokens</th>
                          <th className="py-2">Est. Cost (USD)</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y campus-divider">
                        {aiUsage.map((u, idx) => (
                          <tr key={idx}>
                            <td className="py-2 pr-3 capitalize">{u.mode}</td>
                            <td className="py-2 pr-3">
                              {u.provider_type} / {u.model}
                            </td>
                            <td className="py-2 pr-3">{u.request_count}</td>
                            <td className="py-2 pr-3">{u.total_tokens}</td>
                            <td className="py-2">
                              {u.estimated_cost_usd !== null ? `$${Number(u.estimated_cost_usd).toFixed(4)}` : '—'}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}
            </div>
          )}

          {settingsSubTab === 'privacy' && (
            <div className="space-y-6 max-w-xl">
              <form onSubmit={savePrivacyAndNotifs} className="space-y-4">
                <h3 className="font-bold text-[16px]">Privacy Settings</h3>
                <div>
                  <label className="block text-[13px] font-semibold mb-1">Profile Visibility</label>
                  <select
                    value={privacyForm.profileVisibility}
                    onChange={(e) => setPrivacyForm((p) => ({ ...p, profileVisibility: e.target.value }))}
                    className="campus-input w-full rounded-md px-3 py-2 text-[14px]"
                  >
                    <option value="public">Public (Anyone on CAMPUS)</option>
                    <option value="private">Private (Only Me)</option>
                    <option value="followers">Followers Only</option>
                  </select>
                </div>
                <div>
                  <label className="block text-[13px] font-semibold mb-1">Who can message you</label>
                  <select
                    value={privacyForm.allowMessagesFrom}
                    onChange={(e) => setPrivacyForm((p) => ({ ...p, allowMessagesFrom: e.target.value }))}
                    className="campus-input w-full rounded-md px-3 py-2 text-[14px]"
                  >
                    <option value="everyone">Everyone</option>
                    <option value="followers">Followers Only</option>
                    <option value="nobody">Nobody</option>
                  </select>
                </div>

                <h3 className="font-bold text-[16px] pt-2">Notification Preferences</h3>
                <div className="grid grid-cols-2 gap-2 text-[14px]">
                  {Object.keys(notifForm).map((key) => (
                    <label key={key} className="flex items-center gap-2 capitalize">
                      <input
                        type="checkbox"
                        checked={Boolean(notifForm[key])}
                        onChange={(e) => setNotifForm((n) => ({ ...n, [key]: e.target.checked }))}
                      />
                      <span>{key}</span>
                    </label>
                  ))}
                </div>
                <button type="submit" className="campus-btn-primary px-5 py-2 text-[14px]">
                  Save Preferences
                </button>
              </form>

              <div className="border-t campus-divider pt-4 space-y-2">
                <h3 className="font-bold text-[15px]">Blocked Users</h3>
                {blockedUsers.length === 0 ? (
                  <p className="text-[13px] text-[var(--text-secondary)]">No blocked users.</p>
                ) : (
                  blockedUsers.map((b) => (
                    <div key={b.id} className="flex items-center justify-between p-2 rounded bg-[var(--bg-input)]">
                      <span>{b.full_name} (@{b.username})</span>
                      <button
                        onClick={async () => {
                          await apiRequest(`/users/${b.id}/block`, { method: 'DELETE' });
                          loadBlocked();
                        }}
                        className="campus-btn-secondary px-3 py-1 text-[12px]"
                      >
                        Unblock
                      </button>
                    </div>
                  ))
                )}
              </div>
            </div>
          )}

          {settingsSubTab === 'password' && (
            <form onSubmit={handlePasswordChange} className="space-y-3 max-w-md">
              <input
                type="password"
                required
                value={pwdForm.currentPassword}
                onChange={(e) => setPwdForm((p) => ({ ...p, currentPassword: e.target.value }))}
                placeholder="Current password"
                className="campus-input w-full rounded-md px-3 py-2 text-[14px]"
              />
              <input
                type="password"
                required
                minLength={8}
                value={pwdForm.newPassword}
                onChange={(e) => setPwdForm((p) => ({ ...p, newPassword: e.target.value }))}
                placeholder="New password (min 8 chars)"
                className="campus-input w-full rounded-md px-3 py-2 text-[14px]"
              />
              <button type="submit" className="campus-btn-primary px-5 py-2 text-[14px]">
                Update Password
              </button>
            </form>
          )}

          {settingsSubTab === 'admin' && isAdmin && (
            <div className="space-y-6">
              <div>
                <h3 className="font-bold text-[16px] mb-2">Teacher Badge Verification</h3>
                <div className="space-y-2">
                  {adminUsers.map((u) => (
                    <div
                      key={u.id}
                      className="flex items-center justify-between p-2.5 rounded-md border campus-divider text-[14px]"
                    >
                      <div>
                        <span className="font-semibold">{u.full_name}</span> (@{u.username})
                        <TeacherBadge isTeacher={u.is_teacher} />
                      </div>
                      <button
                        onClick={() => handleToggleTeacherBadge(u)}
                        className="campus-btn-secondary px-3 py-1 text-[12px]"
                      >
                        {u.is_teacher ? 'Revoke Teacher' : 'Verify Teacher'}
                      </button>
                    </div>
                  ))}
                </div>
              </div>

              <div>
                <h3 className="font-bold text-[16px] mb-2">Content Moderation Reports</h3>
                {adminReports.length === 0 ? (
                  <p className="text-[13px] text-[var(--text-secondary)]">No reports submitted.</p>
                ) : (
                  <div className="space-y-2">
                    {adminReports.map((r) => (
                      <div key={r.id} className="p-3 rounded-md border campus-divider space-y-2 text-[13px]">
                        <div className="flex justify-between font-semibold">
                          <span>
                            {r.target_type} • {r.reason}
                          </span>
                          <span className="uppercase">{r.status}</span>
                        </div>
                        <p className="text-[var(--text-secondary)]">{r.details}</p>
                        {r.status === 'pending' && (
                          <div className="flex gap-2">
                            <button
                              onClick={() => handleResolveReport(r.id, 'remove_post')}
                              className="bg-[#FA383E] text-white px-3 py-1 rounded text-[12px] font-semibold"
                            >
                              Remove Content
                            </button>
                            <button
                              onClick={() => handleResolveReport(r.id, 'none')}
                              className="campus-btn-secondary px-3 py-1 text-[12px]"
                            >
                              Dismiss
                            </button>
                          </div>
                        )}
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          )}
        </div>
      )}

      {/* Followers / Following Modal */}
      {listModal && (
        <div className="fixed inset-0 z-50 bg-black/60 flex items-center justify-center p-4">
          <div className="campus-card w-full max-w-md max-h-[75vh] flex flex-col overflow-hidden">
            <div className="flex items-center justify-between px-4 py-3 border-b campus-divider">
              <h3 className="font-bold capitalize">{listModal}</h3>
              <button onClick={() => setListModal(null)} className="text-[14px] text-[#1877F2] font-semibold">
                Close
              </button>
            </div>
            <div className="p-3 overflow-y-auto space-y-2">
              {followList.length === 0 ? (
                <p className="text-center text-[var(--text-secondary)] py-4">Empty list.</p>
              ) : (
                followList.map((u) => (
                  <button
                    key={u.id}
                    onClick={() => {
                      setListModal(null);
                      navigate(`/profile/${u.username}`);
                    }}
                    className="w-full flex items-center gap-2.5 p-2 rounded-md hover:bg-[var(--bg-input)] text-left"
                  >
                    <Avatar name={u.full_name} srcKey={u.avatar_key} size={36} />
                    <div>
                      <div className="flex items-center gap-1.5 font-semibold text-[14px]">
                        {u.full_name}
                        <TeacherBadge isTeacher={u.is_teacher} compact />
                      </div>
                      <p className="text-[12px] text-[var(--text-secondary)]">@{u.username}</p>
                    </div>
                  </button>
                ))
              )}
            </div>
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
    </div>
  );
}
