import React, { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import {
  Bookmark,
  Download,
  ExternalLink,
  FileText,
  Flag,
  Heart,
  MessageCircle,
  MoreHorizontal,
  Send,
  Share2,
  Sparkles,
  Trash2,
} from 'lucide-react';
import { Avatar } from '../common/Avatar.jsx';
import { TeacherBadge } from '../common/TeacherBadge.jsx';
import { PhotoGallery } from '../gallery/PhotoGallery.jsx';
import { PdfViewerModal } from '../documents/PdfViewerModal.jsx';
import { DocPreviewModal } from '../documents/DocPreviewModal.jsx';
import { apiRequest } from '../../services/api.js';
import { useAuth } from '../../context/AuthContext.jsx';
import { downloadFilesAsZip, formatBytes, formatRelativeTime, triggerBrowserDownload } from '../../utils/formatters.js';

export function PostCard({ post, onUpdated, onDeleted, onHashtagClick }) {
  const { user } = useAuth();
  const navigate = useNavigate();
  const [liked, setLiked] = useState(Boolean(post.isLiked));
  const [likeCount, setLikeCount] = useState(post.like_count || 0);
  const [bookmarked, setBookmarked] = useState(Boolean(post.isBookmarked));
  const [downloadCount, setDownloadCount] = useState(post.download_count || 0);
  const [commentCount, setCommentCount] = useState(post.comment_count || 0);
  const [showComments, setShowComments] = useState(false);
  const [comments, setComments] = useState([]);
  const [loadingComments, setLoadingComments] = useState(false);
  const [commentInput, setCommentInput] = useState('');
  const [replyTo, setReplyTo] = useState(null);
  const [menuOpen, setMenuOpen] = useState(false);
  const [reportOpen, setReportOpen] = useState(false);
  const [reportReason, setReportReason] = useState('spam');
  const [reportDetails, setReportDetails] = useState('');
  const [pdfPreview, setPdfPreview] = useState(null);
  const [docPreview, setDocPreview] = useState(null);
  const [toast, setToast] = useState('');

  const media = Array.isArray(post.media) ? post.media : [];
  const images = media.filter((m) => m.media_type === 'image');
  const documents = media.filter((m) => m.media_type !== 'image');
  const isOwner = user?.id === post.author_id;

  const notify = (msg) => {
    setToast(msg);
    setTimeout(() => setToast(''), 2500);
  };

  const handleLike = async () => {
    try {
      const res = await apiRequest(`/posts/${post.id}/like`, { method: 'POST' });
      setLiked(res.liked);
      setLikeCount(res.likeCount);
    } catch (err) {
      notify(err.message);
    }
  };

  const handleBookmark = async () => {
    try {
      const res = await apiRequest(`/posts/${post.id}/bookmark`, { method: 'POST' });
      setBookmarked(res.bookmarked);
      notify(res.bookmarked ? 'Saved to bookmarks' : 'Removed from bookmarks');
    } catch (err) {
      notify(err.message);
    }
  };

  const loadComments = async () => {
    if (showComments) {
      setShowComments(false);
      return;
    }
    setShowComments(true);
    setLoadingComments(true);
    try {
      const res = await apiRequest(`/posts/${post.id}`);
      setComments(res.comments || []);
    } catch (err) {
      notify(err.message);
    } finally {
      setLoadingComments(false);
    }
  };

  const handleCommentSubmit = async (e) => {
    e.preventDefault();
    if (!commentInput.trim()) return;
    try {
      const res = await apiRequest(`/posts/${post.id}/comments`, {
        method: 'POST',
        body: { content: commentInput.trim(), parentCommentId: replyTo?.id || null },
      });
      setComments((prev) => [...prev, res.comment]);
      setCommentCount((c) => c + 1);
      setCommentInput('');
      setReplyTo(null);
    } catch (err) {
      notify(err.message);
    }
  };

  const handleDeleteComment = async (commentId) => {
    try {
      await apiRequest(`/posts/comments/${commentId}`, { method: 'DELETE' });
      setComments((prev) => prev.filter((c) => c.id !== commentId));
      setCommentCount((c) => Math.max(0, c - 1));
    } catch (err) {
      notify(err.message);
    }
  };

  const handleDownloadAll = async (specificMediaId = null) => {
    try {
      const res = await apiRequest(`/posts/${post.id}/download`, {
        method: 'POST',
        body: specificMediaId ? { mediaId: specificMediaId } : {},
      });
      setDownloadCount(res.downloadCount);
      const files = (res.files || []).filter((f) => f.downloadUrl);
      if (files.length === 0) {
        if (res.savedDownloads?.length > 0) {
          notify('Saved to your Downloaded PDFs & Notes for AI analysis!');
        } else {
          notify('Download URL unavailable for this file.');
        }
        return;
      }
      if (files.length === 1) {
        triggerBrowserDownload(files[0].downloadUrl, files[0].fileName);
      } else if (files.every((f) => f.mediaType === 'image')) {
        await downloadFilesAsZip(
          files.map((f) => ({ url: f.downloadUrl, fileName: f.fileName })),
          `${post.title.toLowerCase().replace(/[^a-z0-9]+/g, '-').slice(0, 35) || 'notes'}.zip`
        );
      } else {
        files.forEach((f) => triggerBrowserDownload(f.downloadUrl, f.fileName));
      }
      if (res.savedDownloads?.length > 0) {
        notify('Downloaded & saved to Profile for AI analysis');
      }
    } catch (err) {
      notify(err.message);
    }
  };

  const handleAnalyzeDocInAi = async (docId) => {
    try {
      const res = await apiRequest(`/posts/${post.id}/download`, {
        method: 'POST',
        body: { mediaId: docId },
      });
      setDownloadCount(res.downloadCount);
      const saved = res.savedDownloads?.[0];
      if (saved?.id) {
        navigate(`/chat?tab=ai&sourceId=${saved.id}`);
      } else {
        navigate('/chat?tab=ai');
      }
    } catch (err) {
      notify(err.message);
    }
  };

  const handleShare = async () => {
    const shareUrl = `${window.location.origin}/feed?post=${post.id}`;
    try {
      if (navigator.share) {
        await navigator.share({ title: post.title, text: post.description, url: shareUrl });
      } else {
        await navigator.clipboard.writeText(shareUrl);
        notify('Post link copied to clipboard');
      }
    } catch {}
  };

  const handleDeletePost = async () => {
    if (!window.confirm('Delete this post permanently?')) return;
    try {
      await apiRequest(`/posts/${post.id}`, { method: 'DELETE' });
      onDeleted?.(post.id);
    } catch (err) {
      notify(err.message);
    }
  };

  const handleReportSubmit = async (e) => {
    e.preventDefault();
    try {
      await apiRequest(`/posts/${post.id}/report`, {
        method: 'POST',
        body: { reason: reportReason, details: reportDetails },
      });
      setReportOpen(false);
      setReportDetails('');
      notify('Report submitted for moderation review');
    } catch (err) {
      notify(err.message);
    }
  };

  return (
    <article className="campus-card overflow-hidden">
      {/* Header */}
      <div className="flex items-start justify-between p-4 pb-2">
        <div className="flex items-center gap-3 min-w-0">
          <Link to={`/profile/${post.author_username || post.author_id}`}>
            <Avatar name={post.author_name} srcKey={post.author_avatar_key} size={42} />
          </Link>
          <div className="min-w-0">
            <div className="flex items-center gap-1.5 flex-wrap">
              <Link
                to={`/profile/${post.author_username || post.author_id}`}
                className="font-semibold text-[15px] hover:underline truncate"
              >
                {post.author_name}
              </Link>
              <TeacherBadge isTeacher={post.author_is_teacher} />
            </div>
            <div className="text-[13px] text-[var(--text-secondary)] truncate">
              {[post.college || post.author_college, formatRelativeTime(post.created_at), post.visibility !== 'public' ? post.visibility : null]
                .filter(Boolean)
                .join(' • ')}
            </div>
          </div>
        </div>

        <div className="relative">
          <button
            type="button"
            onClick={() => setMenuOpen((o) => !o)}
            className="p-2 rounded-full hover:bg-[var(--bg-input)] text-[var(--text-secondary)]"
            aria-label="Post options"
          >
            <MoreHorizontal className="w-5 h-5" />
          </button>
          {menuOpen && (
            <div className="absolute right-0 mt-1 w-48 campus-card border campus-divider py-1 z-20 text-[14px]">
              <button
                onClick={() => {
                  setMenuOpen(false);
                  handleShare();
                }}
                className="w-full px-3 py-2 text-left hover:bg-[var(--bg-input)] flex items-center gap-2"
              >
                <Share2 className="w-4 h-4" /> Share / Copy link
              </button>
              <button
                onClick={() => {
                  setMenuOpen(false);
                  setReportOpen(true);
                }}
                className="w-full px-3 py-2 text-left hover:bg-[var(--bg-input)] flex items-center gap-2 text-[#FA383E]"
              >
                <Flag className="w-4 h-4" /> Report post
              </button>
              {isOwner && (
                <button
                  onClick={() => {
                    setMenuOpen(false);
                    handleDeletePost();
                  }}
                  className="w-full px-3 py-2 text-left hover:bg-[var(--bg-input)] flex items-center gap-2 text-[#FA383E]"
                >
                  <Trash2 className="w-4 h-4" /> Delete post
                </button>
              )}
            </div>
          )}
        </div>
      </div>

      {/* Body & Metadata */}
      <div className="px-4 pb-3 space-y-2">
        <h3 className="text-[17px] font-semibold leading-snug">{post.title}</h3>
        {post.description && (
          <p className="text-[15px] whitespace-pre-line text-[var(--text-primary)]">{post.description}</p>
        )}

        <div className="flex flex-wrap items-center gap-1.5 pt-1">
          {post.subject && (
            <span className="rounded-full bg-[#E7F3FF] dark:bg-[#263951] text-[#1877F2] text-[12px] font-semibold px-2.5 py-0.5">
              {post.subject}
            </span>
          )}
          {post.course && (
            <span className="rounded-full bg-[var(--bg-input)] text-[var(--text-secondary)] text-[12px] px-2.5 py-0.5">
              {post.course} {post.branch ? `• ${post.branch}` : ''}
            </span>
          )}
          {post.semester && (
            <span className="rounded-full bg-[var(--bg-input)] text-[var(--text-secondary)] text-[12px] px-2.5 py-0.5">
              Sem {post.semester}
            </span>
          )}
          {(post.hashtags || []).map((tag) => (
            <button
              key={tag}
              type="button"
              onClick={() => onHashtagClick?.(tag)}
              className="text-[13px] text-[#1877F2] hover:underline font-medium"
            >
              #{tag}
            </button>
          ))}
        </div>
      </div>

      {/* Swipeable Handwritten Note Photo Gallery */}
      {images.length > 0 && (
        <PhotoGallery
          images={images}
          title={post.title}
          onDownloadRecord={() => setDownloadCount((c) => c + 1)}
        />
      )}

      {/* Document Attachments (PDF / DOC / DOCX) */}
      {documents.length > 0 && (
        <div className="px-4 pb-3 space-y-2">
          {documents.map((doc) => {
            const isPdf = doc.media_type === 'pdf' || doc.file_name?.toLowerCase().endsWith('.pdf');
            return (
              <div
                key={doc.id || doc.file_key}
                className="flex items-center justify-between gap-3 rounded-lg border campus-divider bg-[var(--bg-page)] p-3"
              >
                <div className="flex items-center gap-3 min-w-0">
                  <div className="w-10 h-10 rounded-lg bg-[#E7F3FF] dark:bg-[#263951] text-[#1877F2] flex items-center justify-center shrink-0">
                    <FileText className="w-5 h-5" />
                  </div>
                  <div className="min-w-0">
                    <p className="font-semibold text-[14px] truncate">{doc.file_name}</p>
                    <p className="text-[12px] text-[var(--text-secondary)]">
                      {isPdf ? 'PDF Document' : 'Word Document'} • {formatBytes(doc.file_size)}
                    </p>
                  </div>
                </div>
                <div className="flex items-center gap-1.5 shrink-0">
                  <button
                    type="button"
                    onClick={() => (isPdf ? setPdfPreview(doc) : setDocPreview(doc))}
                    className="campus-btn-secondary px-3 py-1.5 text-[13px] flex items-center gap-1"
                  >
                    <ExternalLink className="w-3.5 h-3.5" />
                    Preview
                  </button>
                  <button
                    type="button"
                    onClick={() => handleDownloadAll(doc.id)}
                    className="campus-btn-primary px-3 py-1.5 text-[13px] flex items-center gap-1"
                  >
                    <Download className="w-3.5 h-3.5" />
                    <span className="hidden sm:inline">Download</span>
                  </button>
                  {user && (
                    <button
                      type="button"
                      onClick={() => handleAnalyzeDocInAi(doc.id)}
                      className="px-3 py-1.5 rounded-md bg-[#F3E8FF] dark:bg-[#7C3AED]/20 text-[#7C3AED] font-semibold text-[13px] flex items-center gap-1"
                      title="Save note to app and analyze with AI"
                    >
                      <Sparkles className="w-3.5 h-3.5" />
                      <span className="hidden sm:inline">AI Analyze</span>
                    </button>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Counts Row */}
      <div className="flex items-center justify-between px-4 py-2 text-[13px] text-[var(--text-secondary)]">
        <span>{likeCount} {likeCount === 1 ? 'like' : 'likes'}</span>
        <div className="flex items-center gap-3">
          <span>{commentCount} comments</span>
          <span>{downloadCount} downloads</span>
        </div>
      </div>

      <div className="border-t campus-divider mx-4" />

      {/* Action Buttons Row */}
      <div className="grid grid-cols-4 gap-1 px-2 py-1">
        <button
          type="button"
          onClick={handleLike}
          className={`campus-btn-ghost flex items-center justify-center gap-1.5 py-2 text-[14px] touch-target ${
            liked ? 'text-[#FA383E]' : ''
          }`}
        >
          <Heart className={`w-4 h-4 ${liked ? 'fill-[#FA383E]' : ''}`} />
          <span>Like</span>
        </button>
        <button
          type="button"
          onClick={loadComments}
          className="campus-btn-ghost flex items-center justify-center gap-1.5 py-2 text-[14px] touch-target"
        >
          <MessageCircle className="w-4 h-4" />
          <span>Comment</span>
        </button>
        <button
          type="button"
          onClick={handleBookmark}
          className={`campus-btn-ghost flex items-center justify-center gap-1.5 py-2 text-[14px] touch-target ${
            bookmarked ? 'text-[#1877F2]' : ''
          }`}
        >
          <Bookmark className={`w-4 h-4 ${bookmarked ? 'fill-[#1877F2]' : ''}`} />
          <span>Save</span>
        </button>
        <button
          type="button"
          onClick={() => handleDownloadAll()}
          disabled={media.length === 0}
          className="campus-btn-ghost flex items-center justify-center gap-1.5 py-2 text-[14px] touch-target disabled:opacity-40"
        >
          <Download className="w-4 h-4" />
          <span>Download</span>
        </button>
      </div>

      {toast && (
        <div className="mx-4 mb-2 rounded-md bg-[#E7F3FF] dark:bg-[#263951] text-[#1877F2] px-3 py-1.5 text-[13px] font-medium">
          {toast}
        </div>
      )}

      {/* Comments Section */}
      {showComments && (
        <div className="border-t campus-divider px-4 py-3 space-y-3 bg-[var(--bg-page)]/40">
          {loadingComments && <p className="text-[13px] text-[var(--text-secondary)]">Loading comments...</p>}

          {comments
            .filter((c) => !c.parent_comment_id)
            .map((c) => (
              <div key={c.id} className="space-y-2">
                <div className="flex items-start gap-2">
                  <Avatar name={c.author_name} srcKey={c.author_avatar_key} size={32} />
                  <div className="flex-1 rounded-2xl bg-[var(--bg-input)] px-3 py-2 text-[14px]">
                    <div className="flex items-center gap-1.5">
                      <span className="font-semibold text-[13px]">{c.author_name}</span>
                      <TeacherBadge isTeacher={c.author_is_teacher} compact />
                      <span className="text-[11px] text-[var(--text-secondary)]">
                        {formatRelativeTime(c.created_at)}
                      </span>
                    </div>
                    <p className="mt-0.5">{c.content}</p>
                    <div className="flex items-center gap-3 mt-1 text-[12px] text-[var(--text-secondary)]">
                      <button
                        type="button"
                        onClick={() => setReplyTo(c)}
                        className="hover:underline font-medium"
                      >
                        Reply
                      </button>
                      {c.user_id === user?.id && (
                        <button
                          type="button"
                          onClick={() => handleDeleteComment(c.id)}
                          className="hover:underline text-[#FA383E]"
                        >
                          Delete
                        </button>
                      )}
                    </div>
                  </div>
                </div>

                {/* Nested Replies */}
                {comments
                  .filter((r) => r.parent_comment_id === c.id)
                  .map((reply) => (
                    <div key={reply.id} className="flex items-start gap-2 ml-9">
                      <Avatar name={reply.author_name} srcKey={reply.author_avatar_key} size={26} />
                      <div className="flex-1 rounded-2xl bg-[var(--bg-input)] px-3 py-1.5 text-[13px]">
                        <div className="flex items-center gap-1.5">
                          <span className="font-semibold">{reply.author_name}</span>
                          <TeacherBadge isTeacher={reply.author_is_teacher} compact />
                        </div>
                        <p>{reply.content}</p>
                      </div>
                    </div>
                  ))}
              </div>
            ))}

          <form onSubmit={handleCommentSubmit} className="flex items-center gap-2 pt-1">
            <Avatar name={user?.fullName} srcKey={user?.avatarKey} size={32} />
            <div className="flex-1 flex items-center gap-2 rounded-full bg-[var(--bg-input)] px-3 py-1.5">
              <input
                type="text"
                value={commentInput}
                onChange={(e) => setCommentInput(e.target.value)}
                placeholder={replyTo ? `Replying to ${replyTo.author_name}...` : 'Write a comment...'}
                className="flex-1 bg-transparent text-[14px] focus:outline-none"
              />
              {replyTo && (
                <button
                  type="button"
                  onClick={() => setReplyTo(null)}
                  className="text-[11px] text-[var(--text-secondary)]"
                >
                  Cancel
                </button>
              )}
              <button type="submit" className="text-[#1877F2] p-1" aria-label="Post comment">
                <Send className="w-4 h-4" />
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Report Modal */}
      {reportOpen && (
        <div className="fixed inset-0 z-50 bg-black/60 flex items-center justify-center p-4">
          <form onSubmit={handleReportSubmit} className="campus-card w-full max-w-md p-5 space-y-4">
            <h4 className="text-[18px] font-bold">Report Educational Content</h4>
            <div>
              <label className="block text-[13px] font-semibold mb-1">Reason</label>
              <select
                value={reportReason}
                onChange={(e) => setReportReason(e.target.value)}
                className="campus-input w-full rounded-md px-3 py-2 text-[14px]"
              >
                <option value="spam">Spam or unrelated advertising</option>
                <option value="copyright_violation">Copyright violation</option>
                <option value="fake_notes">Fake or blank notes</option>
                <option value="misleading_material">Misleading educational material</option>
                <option value="inappropriate_content">Inappropriate content</option>
                <option value="harassment">Harassment</option>
              </select>
            </div>
            <div>
              <label className="block text-[13px] font-semibold mb-1">Details (optional)</label>
              <textarea
                rows={3}
                value={reportDetails}
                onChange={(e) => setReportDetails(e.target.value)}
                className="campus-input w-full rounded-md px-3 py-2 text-[14px]"
                placeholder="Explain what needs moderation review..."
              />
            </div>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setReportOpen(false)}
                className="campus-btn-secondary px-4 py-2 text-[14px]"
              >
                Cancel
              </button>
              <button type="submit" className="bg-[#FA383E] text-white font-semibold rounded-md px-4 py-2 text-[14px]">
                Submit Report
              </button>
            </div>
          </form>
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
    </article>
  );
}
