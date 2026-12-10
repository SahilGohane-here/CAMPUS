import React, { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import {
  BookOpen,
  Camera,
  FileText,
  Flame,
  GraduationCap,
  Hash,
  Sparkles,
  UserPlus,
  Users,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext.jsx';
import { apiRequest } from '../services/api.js';
import { Avatar } from '../components/common/Avatar.jsx';
import { TeacherBadge } from '../components/common/TeacherBadge.jsx';
import { PostCard } from '../components/feed/PostCard.jsx';
import { PostComposerModal } from '../components/feed/PostComposerModal.jsx';

export function HomePage() {
  const { user } = useAuth();
  const navigate = useNavigate();

  const [posts, setPosts] = useState([]);
  const [highlights, setHighlights] = useState({ popularSubjects: [], trendingHashtags: [], activeUsers: [] });
  const [suggestedUsers, setSuggestedUsers] = useState([]);
  const [classrooms, setClassrooms] = useState([]);
  const [communities, setCommunities] = useState([]);
  const [loading, setLoading] = useState(true);
  const [composerMode, setComposerMode] = useState(null);
  const [feedMode, setFeedMode] = useState('latest');

  const loadHome = async (sortMode = feedMode) => {
    setLoading(true);
    try {
      const [postRes, hlRes, sugRes, clsRes, comRes] = await Promise.all([
        apiRequest(`/posts?sort=${sortMode}&limit=12`),
        apiRequest('/posts/highlights'),
        apiRequest('/users/suggested'),
        apiRequest('/classrooms'),
        apiRequest('/communities'),
      ]);
      setPosts(postRes.posts || []);
      setHighlights(hlRes);
      setSuggestedUsers(sugRes.users || []);
      setClassrooms([
        ...(clsRes.myClassrooms || []),
        ...(clsRes.publicClassrooms || []),
      ].slice(0, 4));
      setCommunities([
        ...(comRes.myCommunities || []),
        ...(comRes.discoverCommunities || []),
      ].slice(0, 4));
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadHome(feedMode);
  }, [feedMode]);

  const handleFollowToggle = async (targetId) => {
    await apiRequest(`/users/${targetId}/follow`, { method: 'POST' });
    setSuggestedUsers((prev) => prev.filter((u) => u.id !== targetId));
  };

  return (
    <div className="max-w-[1280px] mx-auto px-3 sm:px-4 py-4 grid grid-cols-1 lg:grid-cols-[280px_minmax(0,680px)_280px] justify-center gap-5">
      {/* Left Sidebar (Desktop) */}
      <aside className="hidden lg:block space-y-4">
        <div className="campus-card p-4 space-y-3">
          <div className="flex items-center gap-3">
            <Avatar name={user?.fullName} srcKey={user?.avatarKey} size={46} />
            <div className="min-w-0">
              <div className="flex items-center gap-1.5">
                <p className="font-semibold text-[15px] truncate">{user?.fullName}</p>
                <TeacherBadge isTeacher={user?.isTeacher} compact />
              </div>
              <p className="text-[13px] text-[var(--text-secondary)] truncate">
                {user?.college || user?.course || `@${user?.username}`}
              </p>
            </div>
          </div>
          <div className="border-t campus-divider pt-3 space-y-1 text-[14px]">
            <Link to="/feed" className="flex items-center gap-2.5 p-2 rounded-md hover:bg-[var(--bg-input)] font-medium">
              <BookOpen className="w-4 h-4 text-[#1877F2]" /> Explore Notes &amp; Feed
            </Link>
            <Link to="/classroom" className="flex items-center gap-2.5 p-2 rounded-md hover:bg-[var(--bg-input)] font-medium">
              <GraduationCap className="w-4 h-4 text-[#42B72A]" /> Classrooms &amp; Communities
            </Link>
            <Link to="/chat?tab=ai" className="flex items-center gap-2.5 p-2 rounded-md hover:bg-[var(--bg-input)] font-medium">
              <Sparkles className="w-4 h-4 text-[#7C3AED]" /> AI Study Assistant
            </Link>
          </div>
        </div>

        {/* Popular Subjects */}
        <div className="campus-card p-4 space-y-2.5">
          <h3 className="text-[15px] font-bold">Popular Subjects</h3>
          {highlights.popularSubjects?.length === 0 ? (
            <p className="text-[13px] text-[var(--text-secondary)]">Share notes to populate subjects.</p>
          ) : (
            <div className="flex flex-wrap gap-1.5">
              {highlights.popularSubjects.map((s) => (
                <button
                  key={s.subject}
                  onClick={() => navigate(`/feed?subject=${encodeURIComponent(s.subject)}`)}
                  className="rounded-full bg-[#E7F3FF] dark:bg-[#263951] text-[#1877F2] text-[12px] font-semibold px-3 py-1 hover:opacity-90"
                >
                  {s.subject} ({s.post_count})
                </button>
              ))}
            </div>
          )}
        </div>

        {/* Trending Hashtags */}
        <div className="campus-card p-4 space-y-2.5">
          <h3 className="text-[15px] font-bold flex items-center gap-1.5">
            <Hash className="w-4 h-4 text-[#1877F2]" /> Trending Hashtags
          </h3>
          {highlights.trendingHashtags?.length === 0 ? (
            <p className="text-[13px] text-[var(--text-secondary)]">No hashtags yet.</p>
          ) : (
            <div className="flex flex-wrap gap-1.5">
              {highlights.trendingHashtags.map((h) => (
                <button
                  key={h.tag}
                  onClick={() => navigate(`/feed?hashtag=${encodeURIComponent(h.tag)}`)}
                  className="rounded-full bg-[var(--bg-input)] text-[12px] font-medium px-2.5 py-1 hover:bg-[var(--bg-hover)]"
                >
                  #{h.tag}
                </button>
              ))}
            </div>
          )}
        </div>
      </aside>

      {/* Center Column */}
      <section className="space-y-4 w-full max-w-[680px] mx-auto">
        {/* Welcome Banner */}
        <div className="campus-card p-4 bg-gradient-to-r from-[#1877F2]/10 via-[#E7F3FF]/60 to-[#F3E8FF]/60 dark:from-[#263951] dark:to-[#7C3AED]/20">
          <h2 className="text-[20px] font-bold">
            Welcome back, {user?.fullName?.split(' ')[0]}!
          </h2>
          <p className="text-[14px] text-[var(--text-secondary)] mt-0.5">
            Learn Together. Share Knowledge. Study Smarter.
          </p>
        </div>

        {/* Composer Card */}
        <div className="campus-card p-3.5 space-y-3">
          <div className="flex items-center gap-2.5">
            <Avatar name={user?.fullName} srcKey={user?.avatarKey} size={40} />
            <button
              type="button"
              onClick={() => setComposerMode('handwritten_notes')}
              className="flex-1 text-left rounded-full bg-[var(--bg-input)] hover:bg-[var(--bg-hover)] px-4 py-2.5 text-[15px] text-[var(--text-secondary)]"
            >
              What do you want to share?
            </button>
          </div>
          <div className="border-t campus-divider pt-2 grid grid-cols-3 gap-1">
            <button
              type="button"
              onClick={() => setComposerMode('multi_photo_notes')}
              className="campus-btn-ghost flex items-center justify-center gap-1.5 py-2 text-[13px] touch-target"
            >
              <Camera className="w-4 h-4 text-[#42B72A]" />
              <span>Handwritten Photo</span>
            </button>
            <button
              type="button"
              onClick={() => setComposerMode('pdf_notes')}
              className="campus-btn-ghost flex items-center justify-center gap-1.5 py-2 text-[13px] touch-target"
            >
              <FileText className="w-4 h-4 text-[#FA383E]" />
              <span>PDF Notes</span>
            </button>
            <button
              type="button"
              onClick={() => setComposerMode('doc_notes')}
              className="campus-btn-ghost flex items-center justify-center gap-1.5 py-2 text-[13px] touch-target"
            >
              <BookOpen className="w-4 h-4 text-[#1877F2]" />
              <span>Document</span>
            </button>
          </div>
        </div>

        {/* Latest vs Trending Toggle */}
        <div className="flex items-center justify-between px-1">
          <div className="flex items-center gap-2">
            <button
              onClick={() => setFeedMode('latest')}
              className={`px-3.5 py-1.5 rounded-full text-[13px] font-semibold ${
                feedMode === 'latest'
                  ? 'bg-[#1877F2] text-white'
                  : 'bg-[var(--bg-surface)] text-[var(--text-secondary)]'
              }`}
            >
              Latest Activity
            </button>
            <button
              onClick={() => setFeedMode('trending')}
              className={`px-3.5 py-1.5 rounded-full text-[13px] font-semibold flex items-center gap-1 ${
                feedMode === 'trending'
                  ? 'bg-[#1877F2] text-white'
                  : 'bg-[var(--bg-surface)] text-[var(--text-secondary)]'
              }`}
            >
              <Flame className="w-3.5 h-3.5" /> Trending Notes
            </button>
          </div>
          <Link to="/feed" className="text-[13px] font-semibold text-[#1877F2] hover:underline">
            Open Full Feed
          </Link>
        </div>

        {/* Posts List */}
        {loading ? (
          <div className="campus-card p-8 text-center text-[var(--text-secondary)]">
            Loading educational activity...
          </div>
        ) : posts.length === 0 ? (
          <div className="campus-card p-8 text-center space-y-3">
            <p className="font-semibold text-[16px]">No educational posts yet</p>
            <p className="text-[14px] text-[var(--text-secondary)]">
              Be the first to share handwritten notes, PDFs, or question papers!
            </p>
            <button
              onClick={() => setComposerMode('multi_photo_notes')}
              className="campus-btn-primary px-4 py-2 text-[14px]"
            >
              Share First Note
            </button>
          </div>
        ) : (
          <div className="space-y-4">
            {posts.map((post) => (
              <PostCard
                key={post.id}
                post={post}
                onDeleted={(id) => setPosts((prev) => prev.filter((p) => p.id !== id))}
                onHashtagClick={(tag) => navigate(`/feed?hashtag=${encodeURIComponent(tag)}`)}
              />
            ))}
          </div>
        )}
      </section>

      {/* Right Sidebar (Desktop) */}
      <aside className="hidden lg:block space-y-4">
        {/* Suggested Users */}
        <div className="campus-card p-4 space-y-3">
          <h3 className="text-[15px] font-bold">Suggested to Follow</h3>
          {suggestedUsers.length === 0 ? (
            <p className="text-[13px] text-[var(--text-secondary)]">You&apos;re caught up!</p>
          ) : (
            <div className="space-y-2.5">
              {suggestedUsers.slice(0, 5).map((u) => (
                <div key={u.id} className="flex items-center justify-between gap-2">
                  <Link to={`/profile/${u.username}`} className="flex items-center gap-2 min-w-0">
                    <Avatar name={u.full_name} srcKey={u.avatar_key} size={34} />
                    <div className="min-w-0">
                      <div className="flex items-center gap-1">
                        <span className="text-[13px] font-semibold truncate">{u.full_name}</span>
                        <TeacherBadge isTeacher={u.is_teacher} compact />
                      </div>
                      <p className="text-[11px] text-[var(--text-secondary)] truncate">
                        {u.college || `@${u.username}`}
                      </p>
                    </div>
                  </Link>
                  <button
                    onClick={() => handleFollowToggle(u.id)}
                    className="campus-btn-secondary px-2.5 py-1 text-[12px] flex items-center gap-1 shrink-0"
                  >
                    <UserPlus className="w-3.5 h-3.5" /> Follow
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Recommended Classrooms */}
        <div className="campus-card p-4 space-y-2.5">
          <div className="flex items-center justify-between">
            <h3 className="text-[15px] font-bold">Classrooms</h3>
            <Link to="/classroom" className="text-[12px] text-[#1877F2] font-semibold">
              View all
            </Link>
          </div>
          {classrooms.length === 0 ? (
            <p className="text-[13px] text-[var(--text-secondary)]">Create or join a classroom.</p>
          ) : (
            <div className="space-y-2">
              {classrooms.map((c) => (
                <Link
                  key={c.id}
                  to={`/classroom?id=${c.id}`}
                  className="block p-2 rounded-md hover:bg-[var(--bg-input)]"
                >
                  <p className="font-semibold text-[13px] truncate">{c.name}</p>
                  <p className="text-[11px] text-[var(--text-secondary)]">
                    {c.subject || 'General'} • {c.member_count || 1} members
                  </p>
                </Link>
              ))}
            </div>
          )}
        </div>

        {/* Recommended Communities */}
        <div className="campus-card p-4 space-y-2.5">
          <div className="flex items-center justify-between">
            <h3 className="text-[15px] font-bold flex items-center gap-1.5">
              <Users className="w-4 h-4 text-[#42B72A]" /> Communities
            </h3>
            <Link to="/classroom?section=communities" className="text-[12px] text-[#1877F2] font-semibold">
              Explore
            </Link>
          </div>
          {communities.length === 0 ? (
            <p className="text-[13px] text-[var(--text-secondary)]">No communities yet.</p>
          ) : (
            <div className="space-y-2">
              {communities.map((com) => (
                <Link
                  key={com.id}
                  to={`/classroom?community=${com.id}`}
                  className="block p-2 rounded-md hover:bg-[var(--bg-input)]"
                >
                  <p className="font-semibold text-[13px] truncate">{com.name}</p>
                  <p className="text-[11px] text-[var(--text-secondary)]">
                    {com.category} • {com.member_count || 1} members
                  </p>
                </Link>
              ))}
            </div>
          )}
        </div>
      </aside>

      <PostComposerModal
        isOpen={Boolean(composerMode)}
        initialMode={composerMode || 'handwritten_notes'}
        onClose={() => setComposerMode(null)}
        onCreated={(newPost) => setPosts((prev) => [newPost, ...prev])}
      />
    </div>
  );
}
