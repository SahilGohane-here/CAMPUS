import React, { useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  Camera,
  Eye,
  FileText,
  ImagePlus,
  Loader2,
  Trash2,
  X,
} from 'lucide-react';
import { apiRequest, uploadFile } from '../../services/api.js';
import { useAuth } from '../../context/AuthContext.jsx';
import { formatBytes } from '../../utils/formatters.js';

const POST_TYPES = [
  { value: 'handwritten_notes', label: 'Handwritten Notes Photo' },
  { value: 'multi_photo_notes', label: 'Multi-Photo Handwritten Chapter' },
  { value: 'pdf_notes', label: 'PDF Notes' },
  { value: 'doc_notes', label: 'DOC / DOCX Document' },
  { value: 'question_paper', label: 'Question Paper' },
  { value: 'assignment_solution', label: 'Assignment & Solution' },
  { value: 'educational_image', label: 'Educational Diagram / Image' },
  { value: 'study_resource', label: 'Study Resource' },
  { value: 'revision_material', label: 'Revision Material' },
  { value: 'mixed_post', label: 'Mixed Post (Photos + Documents)' },
];

export function PostComposerModal({ isOpen, onClose, onCreated, initialMode = 'handwritten_notes' }) {
  const { user } = useAuth();
  const [tab, setTab] = useState('edit');
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [postType, setPostType] = useState(initialMode);
  const [subject, setSubject] = useState('');
  const [course, setCourse] = useState(user?.course || '');
  const [branch, setBranch] = useState(user?.branch || '');
  const [semester, setSemester] = useState(user?.semester || '');
  const [college, setCollege] = useState(user?.college || '');
  const [university, setUniversity] = useState(user?.university || '');
  const [hashtagsRaw, setHashtagsRaw] = useState('');
  const [visibility, setVisibility] = useState('public');
  const [photos, setPhotos] = useState([]);
  const [docs, setDocs] = useState([]);
  const [publishing, setPublishing] = useState(false);
  const [uploadStatus, setUploadStatus] = useState(null);
  const [error, setError] = useState('');

  if (!isOpen) return null;

  const MAX_BYTES = 50 * 1024 * 1024;

  const handlePhotoFiles = (fileList) => {
    const selected = Array.from(fileList || []);
    const oversized = selected.find((f) => f.size > MAX_BYTES);
    if (oversized) {
      setError(`"${oversized.name}" exceeds the 50 MB per-file limit.`);
      return;
    }
    const valid = selected.filter((f) =>
      ['image/jpeg', 'image/png', 'image/webp'].includes(f.type)
    );
    if (valid.length === 0) {
      setError('Please select JPEG, PNG, or WebP images.');
      return;
    }
    const items = valid.map((file) => ({
      id: `${Date.now()}-${Math.random().toString(36).slice(2)}`,
      file,
      previewUrl: URL.createObjectURL(file),
    }));
    setPhotos((prev) => {
      const next = [...prev, ...items];
      if (next.length > 1 && postType === 'handwritten_notes') {
        setPostType('multi_photo_notes');
      }
      return next;
    });
    setError('');
  };

  const handleDocFiles = (fileList) => {
    const selected = Array.from(fileList || []);
    const oversized = selected.find((f) => f.size > MAX_BYTES);
    if (oversized) {
      setError(`"${oversized.name}" exceeds the 50 MB per-file limit.`);
      return;
    }
    setDocs((prev) => [
      ...prev,
      ...selected.map((file) => ({
        id: `${Date.now()}-${Math.random().toString(36).slice(2)}`,
        file,
      })),
    ]);
    setError('');
  };

  const movePhoto = (idx, dir) => {
    const target = idx + dir;
    if (target < 0 || target >= photos.length) return;
    setPhotos((prev) => {
      const copy = [...prev];
      [copy[idx], copy[target]] = [copy[target], copy[idx]];
      return copy;
    });
  };

  const removePhoto = (id) => {
    setPhotos((prev) => {
      const item = prev.find((p) => p.id === id);
      if (item?.previewUrl) URL.revokeObjectURL(item.previewUrl);
      return prev.filter((p) => p.id !== id);
    });
  };

  const handlePublish = async (e) => {
    e.preventDefault();
    if (!title.trim()) {
      setError('Post title is required');
      return;
    }

    setPublishing(true);
    setUploadStatus(null);
    setError('');

    try {
      const totalFiles = photos.length + docs.length;
      const uploadedMedia = [];
      for (let i = 0; i < photos.length; i += 1) {
        setUploadStatus({ fileName: photos[i].file.name, percent: 0, current: i + 1, total: totalFiles });
        const uploaded = await uploadFile(photos[i].file, {
          category: 'post-images',
          visibility: visibility === 'public' ? 'public' : 'private',
          compressImages: true,
          onProgress: (percent) =>
            setUploadStatus({ fileName: photos[i].file.name, percent, current: i + 1, total: totalFiles }),
        });
        uploadedMedia.push({ ...uploaded, displayOrder: i });
      }

      for (let j = 0; j < docs.length; j += 1) {
        const currentIdx = photos.length + j + 1;
        setUploadStatus({ fileName: docs[j].file.name, percent: 0, current: currentIdx, total: totalFiles });
        const uploaded = await uploadFile(docs[j].file, {
          category: 'post-documents',
          visibility: visibility === 'public' ? 'public' : 'private',
          indexForAi: true,
          onProgress: (percent) =>
            setUploadStatus({ fileName: docs[j].file.name, percent, current: currentIdx, total: totalFiles }),
        });
        uploadedMedia.push({ ...uploaded, displayOrder: photos.length + j });
      }

      const hashtags = hashtagsRaw
        .split(/[,\s]+/)
        .map((t) => t.replace(/^#/, '').trim())
        .filter(Boolean);

      const res = await apiRequest('/posts', {
        method: 'POST',
        body: {
          title: title.trim(),
          description: description.trim(),
          postType,
          subject: subject.trim(),
          course: course.trim(),
          branch: branch.trim(),
          semester: semester.trim(),
          college: college.trim(),
          university: university.trim(),
          hashtags,
          visibility,
          media: uploadedMedia,
        },
      });

      onCreated?.(res.post);
      onClose();
    } catch (err) {
      setError(err.message || 'Failed to publish educational post');
    } finally {
      setPublishing(false);
      setUploadStatus(null);
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/65 flex items-center justify-center p-2 sm:p-4 overflow-y-auto">
      <div className="campus-card w-full max-w-2xl max-h-[92vh] flex flex-col overflow-hidden">
        <div className="flex items-center justify-between px-4 py-3 border-b campus-divider">
          <h3 className="text-[18px] font-bold">Share Educational Resource</h3>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setTab(tab === 'edit' ? 'preview' : 'edit')}
              className="campus-btn-secondary px-3 py-1.5 text-[13px] flex items-center gap-1"
            >
              <Eye className="w-4 h-4" />
              {tab === 'edit' ? 'Preview' : 'Back to Edit'}
            </button>
            <button
              type="button"
              onClick={onClose}
              className="p-2 rounded-full hover:bg-[var(--bg-input)]"
              aria-label="Close composer"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        {tab === 'preview' ? (
          <div className="p-4 overflow-y-auto space-y-3">
            <div className="rounded-lg border campus-divider p-4 space-y-3">
              <div className="text-[12px] font-semibold uppercase text-[#1877F2]">Post Preview</div>
              <h4 className="text-[18px] font-bold">{title || 'Untitled Notes'}</h4>
              <p className="text-[15px] whitespace-pre-line">{description || 'No description yet.'}</p>
              <div className="flex flex-wrap gap-1.5 text-[12px]">
                {subject && <span className="px-2.5 py-0.5 rounded-full bg-[#E7F3FF] text-[#1877F2] font-semibold">{subject}</span>}
                {semester && <span className="px-2.5 py-0.5 rounded-full bg-[var(--bg-input)]">Sem {semester}</span>}
                {course && <span className="px-2.5 py-0.5 rounded-full bg-[var(--bg-input)]">{course}</span>}
              </div>
              {photos.length > 0 && (
                <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 pt-2">
                  {photos.map((p, idx) => (
                    <div key={p.id} className="relative rounded-lg overflow-hidden border campus-divider">
                      <img src={p.previewUrl} alt={`Page ${idx + 1}`} className="w-full h-36 object-cover" />
                      <span className="absolute top-1.5 left-1.5 bg-black/75 text-white text-[11px] font-semibold px-2 py-0.5 rounded-full">
                        Page {idx + 1}/{photos.length}
                      </span>
                    </div>
                  ))}
                </div>
              )}
              {docs.length > 0 && (
                <div className="space-y-1.5">
                  {docs.map((d) => (
                    <div key={d.id} className="flex items-center gap-2 text-[13px] p-2 rounded bg-[var(--bg-input)]">
                      <FileText className="w-4 h-4 text-[#1877F2]" />
                      <span>{d.file.name}</span>
                      <span className="text-[var(--text-secondary)]">({formatBytes(d.file.size)})</span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        ) : (
          <form onSubmit={handlePublish} className="p-4 overflow-y-auto space-y-4">
            {error && (
              <div className="rounded-md bg-[#FA383E]/15 text-[#FA383E] px-3 py-2 text-[13px] font-medium">
                {error}
              </div>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-[13px] font-semibold mb-1">Post Type</label>
                <select
                  value={postType}
                  onChange={(e) => setPostType(e.target.value)}
                  className="campus-input w-full rounded-md px-3 py-2 text-[14px]"
                >
                  {POST_TYPES.map((t) => (
                    <option key={t.value} value={t.value}>
                      {t.label}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-[13px] font-semibold mb-1">Visibility</label>
                <select
                  value={visibility}
                  onChange={(e) => setVisibility(e.target.value)}
                  className="campus-input w-full rounded-md px-3 py-2 text-[14px]"
                >
                  <option value="public">Public (Everyone on CAMPUS)</option>
                  <option value="followers">Followers Only</option>
                  <option value="private">Private (Only Me)</option>
                </select>
              </div>
            </div>

            <div>
              <label className="block text-[13px] font-semibold mb-1">Title *</label>
              <input
                type="text"
                required
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="e.g., Unit 3 DBMS Normalization Handwritten Notes"
                className="campus-input w-full rounded-md px-3 py-2 text-[15px]"
              />
            </div>

            <div>
              <label className="block text-[13px] font-semibold mb-1">Description</label>
              <textarea
                rows={3}
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                placeholder="Topics covered, textbook references, exam tips..."
                className="campus-input w-full rounded-md px-3 py-2 text-[14px]"
              />
            </div>

            {/* Handwritten Note Photos & Camera Capture */}
            <div className="rounded-lg border border-dashed campus-divider p-3 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <p className="text-[14px] font-semibold">Handwritten Note Photos (Multi-Page)</p>
                  <p className="text-[12px] text-[var(--text-secondary)]">
                    Select multiple photos or capture pages directly. Arrange in exact reading order.
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  <label className="campus-btn-secondary px-3 py-1.5 text-[13px] flex items-center gap-1.5 cursor-pointer">
                    <ImagePlus className="w-4 h-4 text-[#42B72A]" />
                    <span>Add Photos</span>
                    <input
                      type="file"
                      accept="image/jpeg,image/png,image/webp"
                      multiple
                      className="hidden"
                      onChange={(e) => {
                        handlePhotoFiles(e.target.files);
                        e.target.value = '';
                      }}
                    />
                  </label>
                  <label className="campus-btn-secondary px-3 py-1.5 text-[13px] flex items-center gap-1.5 cursor-pointer">
                    <Camera className="w-4 h-4 text-[#1877F2]" />
                    <span>Camera</span>
                    <input
                      type="file"
                      accept="image/*"
                      capture="environment"
                      className="hidden"
                      onChange={(e) => {
                        handlePhotoFiles(e.target.files);
                        e.target.value = '';
                      }}
                    />
                  </label>
                </div>
              </div>

              {photos.length > 0 && (
                <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                  {photos.map((p, idx) => (
                    <div key={p.id} className="relative rounded-lg border campus-divider overflow-hidden bg-black/5">
                      <img src={p.previewUrl} alt={`Page ${idx + 1}`} className="w-full h-32 object-cover" />
                      <div className="absolute top-1 left-1 bg-black/75 text-white text-[11px] font-semibold px-2 py-0.5 rounded-full">
                        Page {idx + 1}
                      </div>
                      <div className="flex items-center justify-between bg-[var(--bg-surface)] px-1.5 py-1 border-t campus-divider">
                        <div className="flex items-center gap-1">
                          <button
                            type="button"
                            onClick={() => movePhoto(idx, -1)}
                            disabled={idx === 0}
                            className="p-1 rounded hover:bg-[var(--bg-input)] disabled:opacity-30"
                            title="Move earlier"
                          >
                            <ArrowUp className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => movePhoto(idx, 1)}
                            disabled={idx === photos.length - 1}
                            className="p-1 rounded hover:bg-[var(--bg-input)] disabled:opacity-30"
                            title="Move later"
                          >
                            <ArrowDown className="w-3.5 h-3.5" />
                          </button>
                        </div>
                        <button
                          type="button"
                          onClick={() => removePhoto(p.id)}
                          className="p-1 rounded text-[#FA383E] hover:bg-[var(--bg-input)]"
                          title="Remove photo"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>

            {/* PDF / DOC / DOCX Upload */}
            <div className="rounded-lg border border-dashed campus-divider p-3 space-y-2">
              <div className="flex items-center justify-between gap-2">
                <div>
                  <p className="text-[14px] font-semibold">PDF & DOC / DOCX Attachments</p>
                  <p className="text-[12px] text-[var(--text-secondary)]">Up to 50 MB per document</p>
                </div>
                <label className="campus-btn-secondary px-3 py-1.5 text-[13px] flex items-center gap-1.5 cursor-pointer">
                  <FileText className="w-4 h-4 text-[#1877F2]" />
                  <span>Attach PDF / DOCX</span>
                  <input
                    type="file"
                    accept=".pdf,.doc,.docx,application/pdf,application/msword,application/vnd.openxmlformats-officedocument.wordprocessingml.document"
                    multiple
                    className="hidden"
                    onChange={(e) => {
                      handleDocFiles(e.target.files);
                      e.target.value = '';
                    }}
                  />
                </label>
              </div>
              {docs.map((d) => (
                <div
                  key={d.id}
                  className="flex items-center justify-between rounded bg-[var(--bg-input)] px-3 py-1.5 text-[13px]"
                >
                  <span className="truncate">
                    {d.file.name} ({formatBytes(d.file.size)})
                  </span>
                  <button
                    type="button"
                    onClick={() => setDocs((prev) => prev.filter((item) => item.id !== d.id))}
                    className="text-[#FA383E] p-1"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              ))}
            </div>

            {/* Educational Metadata */}
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5">
              <input
                type="text"
                value={subject}
                onChange={(e) => setSubject(e.target.value)}
                placeholder="Subject (e.g. DBMS)"
                className="campus-input rounded-md px-3 py-2 text-[13px]"
              />
              <input
                type="text"
                value={course}
                onChange={(e) => setCourse(e.target.value)}
                placeholder="Course (e.g. B.Tech)"
                className="campus-input rounded-md px-3 py-2 text-[13px]"
              />
              <input
                type="text"
                value={branch}
                onChange={(e) => setBranch(e.target.value)}
                placeholder="Branch (e.g. CSE)"
                className="campus-input rounded-md px-3 py-2 text-[13px]"
              />
              <input
                type="text"
                value={semester}
                onChange={(e) => setSemester(e.target.value)}
                placeholder="Semester (e.g. 5)"
                className="campus-input rounded-md px-3 py-2 text-[13px]"
              />
              <input
                type="text"
                value={college}
                onChange={(e) => setCollege(e.target.value)}
                placeholder="College"
                className="campus-input rounded-md px-3 py-2 text-[13px]"
              />
              <input
                type="text"
                value={university}
                onChange={(e) => setUniversity(e.target.value)}
                placeholder="University"
                className="campus-input rounded-md px-3 py-2 text-[13px]"
              />
            </div>

            <input
              type="text"
              value={hashtagsRaw}
              onChange={(e) => setHashtagsRaw(e.target.value)}
              placeholder="Hashtags (comma or space separated, e.g. #dbms #gate #handwritten)"
              className="campus-input w-full rounded-md px-3 py-2 text-[13px]"
            />

            {publishing && uploadStatus && (
              <div className="rounded-md bg-[#E7F3FF] dark:bg-[#263951] px-3 py-2 text-[12px] space-y-1">
                <div className="flex items-center justify-between font-medium text-[#1877F2]">
                  <span className="truncate">
                    Uploading {uploadStatus.current}/{uploadStatus.total}: {uploadStatus.fileName}
                  </span>
                  <span className="shrink-0 ml-2">{uploadStatus.percent}%</span>
                </div>
                <div className="w-full h-1.5 rounded-full bg-black/10 dark:bg-white/10 overflow-hidden">
                  <div
                    className="h-full bg-[#1877F2] transition-all duration-150"
                    style={{ width: `${uploadStatus.percent}%` }}
                  />
                </div>
              </div>
            )}

            <div className="flex justify-end gap-2 pt-2 border-t campus-divider">
              <button type="button" onClick={onClose} className="campus-btn-secondary px-4 py-2 text-[14px]">
                Cancel
              </button>
              <button
                type="submit"
                disabled={publishing}
                className="campus-btn-primary px-5 py-2 text-[14px] flex items-center gap-2"
              >
                {publishing && <Loader2 className="w-4 h-4 animate-spin" />}
                {publishing ? 'Uploading & Publishing...' : 'Publish Post'}
              </button>
            </div>
          </form>
        )}
      </div>
    </div>
  );
}
