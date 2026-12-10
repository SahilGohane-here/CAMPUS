import React, { useEffect, useState } from 'react';
import { useLocation } from 'react-router-dom';
import { Filter, Plus, RotateCcw, Search } from 'lucide-react';
import { apiRequest } from '../services/api.js';
import { PostCard } from '../components/feed/PostCard.jsx';
import { PostComposerModal } from '../components/feed/PostComposerModal.jsx';

export function FeedPage() {
  const location = useLocation();
  const params = new URLSearchParams(location.search);

  const [posts, setPosts] = useState([]);
  const [loading, setLoading] = useState(true);
  const [composerOpen, setComposerOpen] = useState(false);
  const [filtersOpen, setFiltersOpen] = useState(false);

  const [filters, setFilters] = useState({
    q: params.get('q') || '',
    subject: params.get('subject') || '',
    hashtag: params.get('hashtag') || '',
    university: '',
    college: '',
    course: '',
    branch: '',
    semester: '',
    postType: '',
    mediaType: '',
    sort: 'latest',
    followingOnly: false,
  });

  const loadFeed = async (activeFilters = filters) => {
    setLoading(true);
    try {
      const qs = new URLSearchParams();
      Object.entries(activeFilters).forEach(([k, v]) => {
        if (v !== '' && v !== false) qs.set(k, String(v));
      });
      const res = await apiRequest(`/posts?${qs.toString()}`);
      setPosts(res.posts || []);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadFeed(filters);
  }, [filters.sort, filters.mediaType, filters.followingOnly, filters.hashtag, filters.subject]);

  const handleApplyFilters = (e) => {
    e.preventDefault();
    loadFeed(filters);
  };

  const resetFilters = () => {
    const clean = {
      q: '',
      subject: '',
      hashtag: '',
      university: '',
      college: '',
      course: '',
      branch: '',
      semester: '',
      postType: '',
      mediaType: '',
      sort: 'latest',
      followingOnly: false,
    };
    setFilters(clean);
    loadFeed(clean);
  };

  return (
    <div className="max-w-[740px] mx-auto px-3 sm:px-4 py-4 space-y-4">
      {/* Header + Create Post */}
      <div className="campus-card p-4 space-y-3">
        <div className="flex items-center justify-between gap-2">
          <div>
            <h1 className="text-[20px] font-bold">Educational Feed &amp; Notes</h1>
            <p className="text-[13px] text-[var(--text-secondary)]">
              Handwritten note galleries, PDFs, question papers &amp; study guides
            </p>
          </div>
          <button
            onClick={() => setComposerOpen(true)}
            className="campus-btn-primary px-4 py-2 text-[14px] flex items-center gap-1.5 shrink-0"
          >
            <Plus className="w-4 h-4" />
            <span>Share Notes</span>
          </button>
        </div>

        {/* Quick Filter Chips & Search */}
        <form onSubmit={handleApplyFilters} className="flex flex-wrap items-center gap-2">
          <div className="flex-1 min-w-[180px] flex items-center gap-2 rounded-full bg-[var(--bg-input)] px-3 py-1.5">
            <Search className="w-4 h-4 text-[var(--text-secondary)]" />
            <input
              type="text"
              value={filters.q}
              onChange={(e) => setFilters((f) => ({ ...f, q: e.target.value }))}
              placeholder="Filter by title, topic, subject..."
              className="w-full bg-transparent text-[14px] focus:outline-none"
            />
          </div>
          <button type="submit" className="campus-btn-secondary px-3.5 py-1.5 text-[13px]">
            Search
          </button>
          <button
            type="button"
            onClick={() => setFiltersOpen((o) => !o)}
            className={`campus-btn-secondary px-3.5 py-1.5 text-[13px] flex items-center gap-1.5 ${
              filtersOpen ? 'ring-2 ring-[#1877F2]' : ''
            }`}
          >
            <Filter className="w-4 h-4" /> Filters
          </button>
        </form>

        <div className="flex flex-wrap items-center gap-1.5">
          {[
            { label: 'Latest', val: 'latest' },
            { label: 'Trending', val: 'trending' },
            { label: 'Most Liked', val: 'most_liked' },
            { label: 'Most Downloaded', val: 'most_downloaded' },
          ].map((s) => (
            <button
              key={s.val}
              onClick={() => setFilters((f) => ({ ...f, sort: s.val }))}
              className={`rounded-full px-3 py-1 text-[12px] font-semibold ${
                filters.sort === s.val
                  ? 'bg-[#E7F3FF] dark:bg-[#263951] text-[#1877F2]'
                  : 'bg-[var(--bg-input)] text-[var(--text-secondary)]'
              }`}
            >
              {s.label}
            </button>
          ))}

          <button
            onClick={() => setFilters((f) => ({ ...f, mediaType: f.mediaType === 'image' ? '' : 'image' }))}
            className={`rounded-full px-3 py-1 text-[12px] font-semibold ${
              filters.mediaType === 'image'
                ? 'bg-[#42B72A]/20 text-[#42B72A]'
                : 'bg-[var(--bg-input)] text-[var(--text-secondary)]'
            }`}
          >
            Handwritten Photos
          </button>
          <button
            onClick={() => setFilters((f) => ({ ...f, mediaType: f.mediaType === 'pdf' ? '' : 'pdf' }))}
            className={`rounded-full px-3 py-1 text-[12px] font-semibold ${
              filters.mediaType === 'pdf'
                ? 'bg-[#FA383E]/15 text-[#FA383E]'
                : 'bg-[var(--bg-input)] text-[var(--text-secondary)]'
            }`}
          >
            PDFs
          </button>
          <button
            onClick={() => setFilters((f) => ({ ...f, followingOnly: !f.followingOnly }))}
            className={`rounded-full px-3 py-1 text-[12px] font-semibold ${
              filters.followingOnly
                ? 'bg-[#1877F2] text-white'
                : 'bg-[var(--bg-input)] text-[var(--text-secondary)]'
            }`}
          >
            Following
          </button>
        </div>

        {/* Advanced Filter Drawer */}
        {filtersOpen && (
          <form onSubmit={handleApplyFilters} className="border-t campus-divider pt-3 grid grid-cols-2 sm:grid-cols-3 gap-2">
            <input
              type="text"
              value={filters.subject}
              onChange={(e) => setFilters((f) => ({ ...f, subject: e.target.value }))}
              placeholder="Subject"
              className="campus-input rounded-md px-3 py-1.5 text-[13px]"
            />
            <input
              type="text"
              value={filters.course}
              onChange={(e) => setFilters((f) => ({ ...f, course: e.target.value }))}
              placeholder="Course (B.Tech, BSc...)"
              className="campus-input rounded-md px-3 py-1.5 text-[13px]"
            />
            <input
              type="text"
              value={filters.branch}
              onChange={(e) => setFilters((f) => ({ ...f, branch: e.target.value }))}
              placeholder="Branch"
              className="campus-input rounded-md px-3 py-1.5 text-[13px]"
            />
            <input
              type="text"
              value={filters.semester}
              onChange={(e) => setFilters((f) => ({ ...f, semester: e.target.value }))}
              placeholder="Semester"
              className="campus-input rounded-md px-3 py-1.5 text-[13px]"
            />
            <input
              type="text"
              value={filters.college}
              onChange={(e) => setFilters((f) => ({ ...f, college: e.target.value }))}
              placeholder="College"
              className="campus-input rounded-md px-3 py-1.5 text-[13px]"
            />
            <input
              type="text"
              value={filters.university}
              onChange={(e) => setFilters((f) => ({ ...f, university: e.target.value }))}
              placeholder="University"
              className="campus-input rounded-md px-3 py-1.5 text-[13px]"
            />
            <div className="col-span-2 sm:col-span-3 flex justify-end gap-2 pt-1">
              <button
                type="button"
                onClick={resetFilters}
                className="campus-btn-secondary px-3 py-1.5 text-[13px] flex items-center gap-1"
              >
                <RotateCcw className="w-3.5 h-3.5" /> Reset
              </button>
              <button type="submit" className="campus-btn-primary px-4 py-1.5 text-[13px]">
                Apply Filters
              </button>
            </div>
          </form>
        )}
      </div>

      {/* Posts Stream */}
      {loading ? (
        <div className="campus-card p-8 text-center text-[var(--text-secondary)]">Loading feed...</div>
      ) : posts.length === 0 ? (
        <div className="campus-card p-8 text-center space-y-2">
          <p className="font-semibold">No posts match your filters</p>
          <button onClick={resetFilters} className="campus-btn-secondary px-4 py-2 text-[13px]">
            Clear Filters
          </button>
        </div>
      ) : (
        <div className="space-y-4">
          {posts.map((p) => (
            <PostCard
              key={p.id}
              post={p}
              onDeleted={(id) => setPosts((prev) => prev.filter((item) => item.id !== id))}
              onHashtagClick={(tag) => setFilters((f) => ({ ...f, hashtag: tag }))}
            />
          ))}
        </div>
      )}

      <PostComposerModal
        isOpen={composerOpen}
        onClose={() => setComposerOpen(false)}
        onCreated={(post) => setPosts((prev) => [post, ...prev])}
      />
    </div>
  );
}
