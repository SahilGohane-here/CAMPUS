import React, { useEffect, useRef, useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import {
  ArrowLeft,
  CheckCheck,
  ChevronDown,
  FileText,
  ImagePlus,
  MessageSquare,
  PanelLeft,
  Paperclip,
  Pin,
  Plus,
  Search,
  Send,
  Settings,
  Sparkles,
  Square,
  Trash2,
  Upload,
  Users,
  X,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext.jsx';
import { apiRequest, getSignedFileUrl, streamApiRequest, uploadFile } from '../services/api.js';
import { Avatar } from '../components/common/Avatar.jsx';
import { TeacherBadge } from '../components/common/TeacherBadge.jsx';
import { PdfViewerModal } from '../components/documents/PdfViewerModal.jsx';
import { AIMessageBubble } from '../components/ai/AIMessageBubble.jsx';
import { formatRelativeTime, triggerBrowserDownload } from '../utils/formatters.js';

export function ChatPage() {
  const { user, socket } = useAuth();
  const location = useLocation();
  const params = new URLSearchParams(location.search);

  const [tab, setTab] = useState(params.get('tab') === 'ai' ? 'ai' : 'personal');
  const [conversations, setConversations] = useState([]);
  const [selectedConvId, setSelectedConvId] = useState(params.get('conv') || null);
  const [messages, setMessages] = useState([]);
  const [msgInput, setMsgInput] = useState('');
  const [pendingAttachments, setPendingAttachments] = useState([]);
  const [convSearch, setConvSearch] = useState('');
  const [onlineUsers, setOnlineUsers] = useState(new Set());
  const [newChatOpen, setNewChatOpen] = useState(false);
  const [chatUserQuery, setChatUserQuery] = useState('');
  const [searchedUsers, setSearchedUsers] = useState([]);
  const [suggestedUsers, setSuggestedUsers] = useState([]);
  const [newGroupOpen, setNewGroupOpen] = useState(false);
  const [groupForm, setGroupForm] = useState({ name: '', description: '', memberIds: [] });
  const [groupSettingsOpen, setGroupSettingsOpen] = useState(false);

  // AI Assistant state
  const [aiConvs, setAiConvs] = useState([]);
  const [activeAiConvId, setActiveAiConvId] = useState(null);
  const [aiMessages, setAiMessages] = useState([]);
  const [aiInput, setAiInput] = useState('');
  const [aiProviders, setAiProviders] = useState([]);
  const [aiLoading, setAiLoading] = useState(false);
  const [aiError, setAiError] = useState('');
  const [aiDocUploadStatus, setAiDocUploadStatus] = useState(null);
  const [chatAttachError, setChatAttachError] = useState('');
  const [chatAttachProgress, setChatAttachProgress] = useState(null);
  const [indexedDocs, setIndexedDocs] = useState([]);
  const [downloadedNotes, setDownloadedNotes] = useState([]);
  const [selectedSourceIds, setSelectedSourceIds] = useState(() => {
    const src = params.get('sourceId');
    return src ? [src] : [];
  });
  const [pasteNoteOpen, setPasteNoteOpen] = useState(false);
  const [pasteNote, setPasteNote] = useState({ title: '', content: '' });
  const [showAiSidebarMobile, setShowAiSidebarMobile] = useState(false);
  const [showJumpToLatest, setShowJumpToLatest] = useState(false);
  const [quizModalOpen, setQuizModalOpen] = useState(false);
  const [quizConfig, setQuizConfig] = useState({ questionCount: 5, difficulty: 'medium', topic: '' });
  const [summarizeModalOpen, setSummarizeModalOpen] = useState(false);
  const [summarizeText, setSummarizeText] = useState('');

  const [pdfPreview, setPdfPreview] = useState(null);
  const msgEndRef = useRef(null);
  const aiScrollRef = useRef(null);
  const aiEndRef = useRef(null);
  const aiAbortRef = useRef(null);
  const aiNearBottomRef = useRef(true);
  const scrollRafRef = useRef(null);

  const loadConversations = async () => {
    const res = await apiRequest('/conversations');
    setConversations(res.conversations || []);
  };

  const loadMessages = async (convId) => {
    if (!convId) return;
    const res = await apiRequest(`/conversations/${convId}/messages`);
    setMessages(res.messages || []);
    await apiRequest(`/conversations/${convId}/read`, { method: 'POST' }).catch(() => {});
    setConversations((prev) => prev.map((c) => (c.id === convId ? { ...c, unreadCount: 0 } : c)));
    if (socket) socket.emit('conversation:join', convId);
  };

  const loadAiSetup = async () => {
    const [convRes, provRes, dlRes] = await Promise.all([
      apiRequest('/ai/conversations'),
      apiRequest('/ai/providers'),
      apiRequest('/profile/downloads').catch(() => ({ downloads: [] })),
    ]);
    setAiConvs(convRes.conversations || []);
    const enabled = (provRes.providers || []).filter((p) => p.isEnabled);
    setAiProviders(enabled);
    setDownloadedNotes(dlRes.downloads || []);
  };

  const loadAiMessages = async (convId) => {
    if (!convId) {
      setAiMessages([]);
      return;
    }
    const res = await apiRequest(`/ai/conversations/${convId}`);
    setAiMessages(res.messages || []);
  };

  useEffect(() => {
    const qp = new URLSearchParams(location.search);
    if (qp.get('tab') === 'ai') setTab('ai');
    const srcId = qp.get('sourceId');
    if (srcId) {
      setSelectedSourceIds((prev) => (prev.includes(srcId) ? prev : [...prev, srcId]));
    }
  }, [location.search]);

  useEffect(() => {
    if (!newChatOpen) return;
    const term = chatUserQuery.trim();
    if (!term) {
      setSearchedUsers([]);
      return;
    }
    const timer = setTimeout(async () => {
      try {
        const res = await apiRequest(`/search?q=${encodeURIComponent(term)}`);
        setSearchedUsers(res.users || []);
      } catch {}
    }, 220);
    return () => clearTimeout(timer);
  }, [chatUserQuery, newChatOpen]);

  useEffect(() => {
    loadConversations();
    loadAiSetup();
    apiRequest('/users/suggested').then((r) => setSuggestedUsers(r.users || [])).catch(() => {});
  }, []);

  useEffect(() => {
    if (selectedConvId) {
      loadMessages(selectedConvId);
      const conv = conversations.find((c) => c.id === selectedConvId);
      if (conv?.type === 'group') setTab('group');
    }
  }, [selectedConvId]);

  useEffect(() => {
    if (!socket) return;

    const onNewMsg = (msg) => {
      if (msg.conversation_id === selectedConvId) {
        setMessages((prev) => (prev.some((m) => m.id === msg.id) ? prev : [...prev, msg]));
        apiRequest(`/conversations/${selectedConvId}/read`, { method: 'POST' }).catch(() => {});
      }
      loadConversations();
    };

    const onRead = ({ conversationId, userId, readAt }) => {
      if (conversationId === selectedConvId) {
        setMessages((prev) =>
          prev.map((m) =>
            m.sender_id === user?.id
              ? { ...m, readBy: [...(m.readBy || []), { user_id: userId, read_at: readAt }] }
              : m
          )
        );
      }
    };

    const onPresence = ({ userId, online }) => {
      setOnlineUsers((prev) => {
        const next = new Set(prev);
        if (online) next.add(userId);
        else next.delete(userId);
        return next;
      });
    };

    socket.on('message:new', onNewMsg);
    socket.on('message:read', onRead);
    socket.on('presence:update', onPresence);
    return () => {
      socket.off('message:new', onNewMsg);
      socket.off('message:read', onRead);
      socket.off('presence:update', onPresence);
    };
  }, [socket, selectedConvId, user?.id]);

  useEffect(() => {
    msgEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages]);

  const scrollAiToBottom = (behavior = 'smooth') => {
    if (scrollRafRef.current) cancelAnimationFrame(scrollRafRef.current);
    scrollRafRef.current = requestAnimationFrame(() => {
      aiEndRef.current?.scrollIntoView({ behavior });
    });
  };

  useEffect(() => {
    if (tab !== 'ai') return;
    if (aiNearBottomRef.current) {
      scrollAiToBottom(aiLoading ? 'auto' : 'smooth');
    }
  }, [aiMessages, tab, aiLoading]);

  const handleAiScroll = () => {
    const el = aiScrollRef.current;
    if (!el) return;
    const distanceFromBottom = el.scrollHeight - el.scrollTop - el.clientHeight;
    const nearBottom = distanceFromBottom < 90;
    aiNearBottomRef.current = nearBottom;
    setShowJumpToLatest(!nearBottom && aiMessages.length > 0);
  };

  const handleAttachFiles = async (fileList) => {
    if (!selectedConvId) return;
    const files = Array.from(fileList || []);
    if (files.length === 0) return;
    setChatAttachError('');
    try {
      for (let i = 0; i < files.length; i += 1) {
        const f = files[i];
        setChatAttachProgress({ fileName: f.name, percent: 0, current: i + 1, total: files.length });
        const uploaded = await uploadFile(f, {
          category: 'chat-attachments',
          visibility: 'private',
          scopeType: 'conversation',
          scopeId: selectedConvId,
          onProgress: (percent) =>
            setChatAttachProgress({ fileName: f.name, percent, current: i + 1, total: files.length }),
        });
        setPendingAttachments((prev) => [...prev, uploaded]);
      }
    } catch (err) {
      setChatAttachError(err.message || 'Failed to upload chat attachment.');
    } finally {
      setChatAttachProgress(null);
    }
  };

  const handleSendMessage = async (e) => {
    e.preventDefault();
    if (!selectedConvId || (!msgInput.trim() && pendingAttachments.length === 0)) return;

    const res = await apiRequest(`/conversations/${selectedConvId}/messages`, {
      method: 'POST',
      body: { content: msgInput.trim(), attachments: pendingAttachments },
    });
    setMessages((prev) => (prev.some((m) => m.id === res.message.id) ? prev : [...prev, res.message]));
    setMsgInput('');
    setPendingAttachments([]);
    loadConversations();
  };

  const handleStartDirectChat = async (recipientId) => {
    const res = await apiRequest('/conversations', { method: 'POST', body: { recipientId } });
    setNewChatOpen(false);
    await loadConversations();
    setTab('personal');
    setSelectedConvId(res.conversation.id);
  };

  const handleCreateGroup = async (e) => {
    e.preventDefault();
    const res = await apiRequest('/groups', { method: 'POST', body: groupForm });
    setNewGroupOpen(false);
    setGroupForm({ name: '', description: '', memberIds: [] });
    await loadConversations();
    setTab('group');
    setSelectedConvId(res.group.conversation_id);
  };

  const handleAiDocumentUpload = async (file) => {
    if (!file) return;
    setAiError('');
    setAiDocUploadStatus({ fileName: file.name, percent: 0 });
    try {
      const uploaded = await uploadFile(file, {
        category: 'ai-documents',
        visibility: 'private',
        indexForAi: true,
        onProgress: (percent) => setAiDocUploadStatus({ fileName: file.name, percent }),
      });
      if (!uploaded.textExtracted) {
        setAiError(
          uploaded.extractionMessage ||
            'No text could be extracted from this file (handwritten OCR is not enabled on the server).'
        );
        return;
      }
      setIndexedDocs((prev) => [...prev, { id: uploaded.objectId, title: uploaded.fileName }]);
      setSelectedSourceIds((prev) => [...prev, uploaded.objectId]);
    } catch (err) {
      setAiError(err.message);
    } finally {
      setAiDocUploadStatus(null);
    }
  };

  const handleIngestPastedNote = async (e) => {
    e.preventDefault();
    const res = await apiRequest('/ai/documents/ingest', { method: 'POST', body: pasteNote });
    setIndexedDocs((prev) => [...prev, { id: res.sourceId, title: res.title }]);
    setSelectedSourceIds((prev) => [...prev, res.sourceId]);
    setPasteNoteOpen(false);
    setPasteNote({ title: '', content: '' });
  };

  const handleStopAiGeneration = () => {
    aiAbortRef.current?.abort();
    aiAbortRef.current = null;
    setAiMessages((prev) => prev.map((m) => (m.streaming ? { ...m, streaming: false } : m)));
    setAiLoading(false);
  };

  const createBufferedDeltaHandler = (targetId) => {
    let buffered = '';
    let rafId = null;

    const flush = () => {
      rafId = null;
      if (!buffered) return;
      const chunk = buffered;
      buffered = '';
      setAiMessages((prev) =>
        prev.map((m) => (m.id === targetId ? { ...m, content: `${m.content}${chunk}` } : m))
      );
    };

    return {
      push(delta) {
        buffered += delta;
        if (rafId === null) {
          rafId = requestAnimationFrame(flush);
        }
      },
      flushNow() {
        if (rafId !== null) {
          cancelAnimationFrame(rafId);
          rafId = null;
        }
        flush();
      },
    };
  };

  const handleAiSend = async (e, overridePrompt = null) => {
    e?.preventDefault();
    const text = (overridePrompt || aiInput).trim();
    if (!text || aiLoading) return;

    setAiLoading(true);
    setAiError('');
    aiNearBottomRef.current = true;
    setShowJumpToLatest(false);

    const tempUserId = `tmp-u-${Date.now()}`;
    const tempAssistantId = `tmp-a-${Date.now()}`;
    setAiMessages((prev) => [
      ...prev,
      { id: tempUserId, role: 'user', content: text },
      { id: tempAssistantId, role: 'assistant', content: '', streaming: true, citations: [] },
    ]);
    if (!overridePrompt) setAiInput('');

    const controller = new AbortController();
    aiAbortRef.current = controller;
    let resolvedConvId = activeAiConvId;
    const deltaBuffer = createBufferedDeltaHandler(tempAssistantId);

    try {
      const done = await streamApiRequest('/ai/chat/stream', {
        body: {
          conversationId: activeAiConvId,
          message: text,
          mode: 'auto',
          sourceIds: selectedSourceIds,
        },
        signal: controller.signal,
        onMeta: (meta) => {
          if (meta?.conversationId && !resolvedConvId) {
            resolvedConvId = meta.conversationId;
            setActiveAiConvId(meta.conversationId);
          }
        },
        onDelta: (delta) => {
          deltaBuffer.push(delta);
        },
      });

      deltaBuffer.flushNow();

      if (done?.conversationId && !activeAiConvId) {
        setActiveAiConvId(done.conversationId);
        loadAiSetup();
      } else if (!activeAiConvId && resolvedConvId) {
        loadAiSetup();
      }

      if (done?.message) {
        setAiMessages((prev) =>
          prev.map((m) =>
            m.id === tempAssistantId
              ? { ...done.message, citations: done.citations || [], streaming: false }
              : m
          )
        );
      } else {
        setAiMessages((prev) =>
          prev.map((m) => (m.id === tempAssistantId ? { ...m, streaming: false } : m))
        );
      }
    } catch (err) {
      deltaBuffer.flushNow();
      if (err?.name === 'AbortError' || controller.signal.aborted) {
        setAiMessages((prev) =>
          prev
            .map((m) => (m.id === tempAssistantId ? { ...m, streaming: false } : m))
            .filter((m) => !(m.id === tempAssistantId && !m.content))
        );
      } else {
        setAiError(err.message || 'AI request failed');
        setAiMessages((prev) =>
          prev
            .map((m) => (m.id === tempAssistantId ? { ...m, streaming: false } : m))
            .filter((m) => !(m.id === tempAssistantId && !m.content))
        );
      }
    } finally {
      aiAbortRef.current = null;
      setAiLoading(false);
    }
  };

  const handleRegenerateAi = async (assistantMsgId) => {
    if (aiLoading) return;
    const msgIdx = aiMessages.findIndex((m) => m.id === assistantMsgId);
    if (msgIdx <= 0) return;

    let promptText = '';
    for (let i = msgIdx - 1; i >= 0; i -= 1) {
      if (aiMessages[i].role === 'user' && aiMessages[i].content?.trim()) {
        promptText = aiMessages[i].content.trim();
        break;
      }
    }
    if (!promptText) return;

    const isLatestAssistant = msgIdx === aiMessages.length - 1;
    setAiLoading(true);
    setAiError('');
    aiNearBottomRef.current = true;
    setShowJumpToLatest(false);

    const prevSnapshot = aiMessages[msgIdx];
    const targetId = isLatestAssistant ? assistantMsgId : `tmp-regen-${Date.now()}`;

    setAiMessages((prev) =>
      isLatestAssistant
        ? prev.map((m) =>
            m.id === assistantMsgId ? { ...m, content: '', quiz: null, streaming: true } : m
          )
        : [
            ...prev,
            { id: `tmp-ru-${Date.now()}`, role: 'user', content: promptText },
            { id: targetId, role: 'assistant', content: '', streaming: true, citations: [] },
          ]
    );

    const controller = new AbortController();
    aiAbortRef.current = controller;
    const deltaBuffer = createBufferedDeltaHandler(targetId);

    try {
      const done = await streamApiRequest('/ai/chat/stream', {
        body: {
          conversationId: activeAiConvId,
          message: promptText,
          mode: 'auto',
          sourceIds: selectedSourceIds,
          regenerate: isLatestAssistant,
        },
        signal: controller.signal,
        onDelta: (delta) => {
          deltaBuffer.push(delta);
        },
      });

      deltaBuffer.flushNow();

      if (done?.message) {
        setAiMessages((prev) =>
          prev.map((m) =>
            m.id === targetId
              ? { ...done.message, citations: done.citations || [], streaming: false }
              : m
          )
        );
      } else {
        setAiMessages((prev) =>
          prev.map((m) => (m.id === targetId ? { ...m, streaming: false } : m))
        );
      }
    } catch (err) {
      deltaBuffer.flushNow();
      if (err?.name === 'AbortError' || controller.signal.aborted) {
        setAiMessages((prev) =>
          prev.map((m) =>
            m.id === targetId
              ? { ...m, content: m.content || prevSnapshot.content, streaming: false }
              : m
          )
        );
      } else {
        setAiError(err.message || 'Failed to regenerate response');
        if (isLatestAssistant) {
          setAiMessages((prev) =>
            prev.map((m) => (m.id === targetId ? prevSnapshot : m))
          );
        } else {
          setAiMessages((prev) =>
            prev
              .map((m) => (m.id === targetId ? { ...m, streaming: false } : m))
              .filter((m) => !(m.id === targetId && !m.content))
          );
        }
      }
    } finally {
      aiAbortRef.current = null;
      setAiLoading(false);
    }
  };

  const handleQuickSummarize = async (customText = '') => {
    if (aiLoading) return;
    const trimmed = customText.trim();
    if (!trimmed && selectedSourceIds.length === 0) {
      setSummarizeModalOpen(true);
      return;
    }

    setSummarizeModalOpen(false);
    setAiLoading(true);
    setAiError('');
    aiNearBottomRef.current = true;
    const tempUserId = `tmp-su-${Date.now()}`;
    const tempAssistantId = `tmp-sa-${Date.now()}`;
    const userLabel = trimmed
      ? `Summarize notes:\n${trimmed.slice(0, 220)}${trimmed.length > 220 ? '...' : ''}`
      : 'Summarize my selected study notes.';

    setAiMessages((prev) => [
      ...prev,
      { id: tempUserId, role: 'user', content: userLabel },
      { id: tempAssistantId, role: 'assistant', content: '', streaming: true, citations: [] },
    ]);

    try {
      const res = await apiRequest('/ai/summarize', {
        method: 'POST',
        body: {
          text: trimmed,
          sourceIds: selectedSourceIds,
          mode: 'auto',
          conversationId: activeAiConvId,
          saveToConversation: true,
        },
      });
      if (res.conversationId && !activeAiConvId) {
        setActiveAiConvId(res.conversationId);
        loadAiSetup();
      }
      setAiMessages((prev) =>
        prev.map((m) =>
          m.id === tempAssistantId
            ? {
                ...(res.message || { id: tempAssistantId, role: 'assistant', content: res.text }),
                citations: res.citations || [],
                streaming: false,
              }
            : m
        )
      );
      setSummarizeText('');
    } catch (err) {
      setAiError(err.message || 'Summarization failed');
      setAiMessages((prev) => prev.filter((m) => m.id !== tempAssistantId));
    } finally {
      setAiLoading(false);
    }
  };

  const handleGenerateQuiz = async (e) => {
    e?.preventDefault();
    if (aiLoading) return;
    const topicText = quizConfig.topic.trim();
    if (!topicText && selectedSourceIds.length === 0) {
      setAiError('Enter a topic or select at least one document source to generate MCQs.');
      return;
    }

    setQuizModalOpen(false);
    setAiLoading(true);
    setAiError('');
    aiNearBottomRef.current = true;

    const count = Math.min(20, Math.max(1, Number(quizConfig.questionCount) || 5));
    const difficulty = quizConfig.difficulty || 'medium';
    const userLabel = `Generate ${count} ${difficulty} MCQs${topicText ? ` on ${topicText}` : ''}`;
    const tempUserId = `tmp-qu-${Date.now()}`;
    const tempAssistantId = `tmp-qa-${Date.now()}`;

    setAiMessages((prev) => [
      ...prev,
      { id: tempUserId, role: 'user', content: userLabel },
      { id: tempAssistantId, role: 'assistant', content: '', streaming: true, citations: [] },
    ]);

    try {
      const res = await apiRequest('/ai/generate-quiz', {
        method: 'POST',
        body: {
          topic: topicText,
          questionCount: count,
          difficulty,
          sourceIds: selectedSourceIds,
          mode: 'auto',
          conversationId: activeAiConvId,
          saveToConversation: true,
        },
      });
      if (res.conversationId && !activeAiConvId) {
        setActiveAiConvId(res.conversationId);
        loadAiSetup();
      }
      setAiMessages((prev) =>
        prev.map((m) =>
          m.id === tempAssistantId
            ? {
                ...(res.message || { id: tempAssistantId, role: 'assistant', content: res.text }),
                quiz: res.quiz || res.message?.quiz || null,
                citations: res.citations || [],
                streaming: false,
              }
            : m
        )
      );
      setQuizConfig((prev) => ({ ...prev, topic: '' }));
    } catch (err) {
      setAiError(err.message || 'Quiz generation failed');
      setAiMessages((prev) => prev.filter((m) => m.id !== tempAssistantId));
    } finally {
      setAiLoading(false);
    }
  };

  const filteredConversations = conversations
    .filter((c) => (tab === 'group' ? c.type === 'group' : c.type === 'direct'))
    .filter((c) => {
      if (!convSearch.trim()) return true;
      const name = c.type === 'group' ? c.group_name : c.peer?.fullName || '';
      return name.toLowerCase().includes(convSearch.toLowerCase());
    });

  const activeConv = conversations.find((c) => c.id === selectedConvId);

  return (
    <div className="max-w-6xl mx-auto px-0 sm:px-4 py-0 sm:py-4 h-[calc(100vh-112px)] md:h-[calc(100vh-64px)] flex flex-col">
      {/* Top Chat Area Switcher */}
      <div className="campus-card rounded-none sm:rounded-t-lg px-3 py-2 flex flex-wrap items-center justify-between gap-2 border-b campus-divider">
        <div className="flex items-center gap-1.5">
          <button
            onClick={() => setTab('personal')}
            className={`px-3.5 py-1.5 rounded-full text-[13px] font-semibold flex items-center gap-1.5 ${
              tab === 'personal' ? 'bg-[#1877F2] text-white' : 'bg-[var(--bg-input)] text-[var(--text-secondary)]'
            }`}
          >
            <MessageSquare className="w-4 h-4" /> Personal Chats
          </button>
          <button
            onClick={() => setTab('group')}
            className={`px-3.5 py-1.5 rounded-full text-[13px] font-semibold flex items-center gap-1.5 ${
              tab === 'group' ? 'bg-[#1877F2] text-white' : 'bg-[var(--bg-input)] text-[var(--text-secondary)]'
            }`}
          >
            <Users className="w-4 h-4" /> Group Chats
          </button>
          <button
            onClick={() => setTab('ai')}
            className={`px-3.5 py-1.5 rounded-full text-[13px] font-semibold flex items-center gap-1.5 ${
              tab === 'ai' ? 'bg-[#7C3AED] text-white' : 'bg-[#F3E8FF] dark:bg-[#7C3AED]/20 text-[#7C3AED]'
            }`}
          >
            <Sparkles className="w-4 h-4" /> AI Assistant
          </button>
        </div>

        {tab === 'personal' && (
          <button onClick={() => setNewChatOpen(true)} className="campus-btn-primary px-3 py-1.5 text-[12px] flex items-center gap-1">
            <Plus className="w-4 h-4" /> New Chat
          </button>
        )}
        {tab === 'group' && (
          <button onClick={() => setNewGroupOpen(true)} className="campus-btn-primary px-3 py-1.5 text-[12px] flex items-center gap-1">
            <Plus className="w-4 h-4" /> New Group
          </button>
        )}
      </div>

      {/* ==================== PERSONAL & GROUP CHATS ==================== */}
      {tab !== 'ai' && (
        <div className="flex-1 campus-card rounded-none sm:rounded-b-lg overflow-hidden grid grid-cols-1 md:grid-cols-[320px_1fr] min-h-0">
          {/* Conversation List (hidden on mobile when chat is selected) */}
          <div
            className={`border-r campus-divider flex flex-col min-h-0 ${
              selectedConvId ? 'hidden md:flex' : 'flex'
            }`}
          >
            <div className="p-2.5 border-b campus-divider">
              <div className="flex items-center gap-2 rounded-full bg-[var(--bg-input)] px-3 py-1.5">
                <Search className="w-4 h-4 text-[var(--text-secondary)]" />
                <input
                  type="text"
                  value={convSearch}
                  onChange={(e) => setConvSearch(e.target.value)}
                  placeholder="Search conversations..."
                  className="bg-transparent text-[13px] w-full focus:outline-none"
                />
              </div>
            </div>
            <div className="flex-1 overflow-y-auto divide-y campus-divider">
              {filteredConversations.length === 0 ? (
                <p className="p-6 text-center text-[13px] text-[var(--text-secondary)]">
                  No {tab === 'group' ? 'group' : 'personal'} conversations yet.
                </p>
              ) : (
                filteredConversations.map((c) => {
                  const isSelfChat = c.type === 'direct' && (c.peer?.isSelf || c.peer?.id === user?.id);
                  const title =
                    c.type === 'group'
                      ? c.group_name
                      : isSelfChat
                      ? `${c.peer?.fullName || user?.fullName} (You)`
                      : c.peer?.fullName || 'Chat';
                  const isOnline = !isSelfChat && c.peer && onlineUsers.has(c.peer.id);
                  return (
                    <button
                      key={c.id}
                      onClick={() => setSelectedConvId(c.id)}
                      className={`w-full text-left px-3 py-3 flex items-center gap-3 hover:bg-[var(--bg-input)] ${
                        selectedConvId === c.id ? 'bg-[#E7F3FF]/60 dark:bg-[#263951]/50' : ''
                      }`}
                    >
                      <Avatar name={title} srcKey={c.peer?.avatarKey || c.group_image_key} size={42} online={isOnline} />
                      <div className="flex-1 min-w-0">
                        <div className="flex items-center justify-between gap-1">
                          <div className="flex items-center gap-1 min-w-0">
                            <span className="font-semibold text-[14px] truncate">{title}</span>
                            {c.peer?.isTeacher && <TeacherBadge isTeacher compact />}
                          </div>
                          {c.unreadCount > 0 && (
                            <span className="min-w-[20px] h-5 rounded-full bg-[#1877F2] text-white text-[11px] font-bold flex items-center justify-center px-1.5">
                              {c.unreadCount}
                            </span>
                          )}
                        </div>
                        <p className="text-[12px] text-[var(--text-secondary)] truncate">
                          {c.lastMessage?.content || 'No messages yet'}
                        </p>
                      </div>
                    </button>
                  );
                })
              )}
            </div>
          </div>

          {/* Active Conversation Pane */}
          <div className={`flex flex-col min-h-0 ${!selectedConvId ? 'hidden md:flex' : 'flex'}`}>
            {!activeConv ? (
              <div className="flex-1 flex flex-col items-center justify-center text-[var(--text-secondary)] p-6">
                <MessageSquare className="w-10 h-10 mb-2 opacity-50" />
                <p>Select a conversation or start a new chat</p>
              </div>
            ) : (
              <>
                <div className="px-4 py-2.5 border-b campus-divider flex items-center justify-between">
                  <div className="flex items-center gap-2.5">
                    <button
                      onClick={() => setSelectedConvId(null)}
                      className="md:hidden p-1.5 rounded-full hover:bg-[var(--bg-input)]"
                      aria-label="Back to chats"
                    >
                      <ArrowLeft className="w-5 h-5" />
                    </button>
                    <Avatar
                      name={activeConv.type === 'group' ? activeConv.group_name : activeConv.peer?.fullName}
                      srcKey={activeConv.peer?.avatarKey}
                      size={36}
                      online={activeConv.peer && onlineUsers.has(activeConv.peer.id)}
                    />
                    <div>
                      <div className="flex items-center gap-1.5 font-semibold text-[15px]">
                        <span>
                          {activeConv.type === 'group'
                            ? activeConv.group_name
                            : activeConv.peer?.isSelf || activeConv.peer?.id === user?.id
                            ? `${activeConv.peer?.fullName || user?.fullName} (You)`
                            : activeConv.peer?.fullName}
                        </span>
                        {activeConv.peer?.isTeacher && <TeacherBadge isTeacher compact />}
                      </div>
                      <p className="text-[11px] text-[var(--text-secondary)]">
                        {activeConv.type === 'group'
                          ? `${activeConv.members?.length || 0} members`
                          : activeConv.peer?.isSelf || activeConv.peer?.id === user?.id
                          ? 'Your personal space'
                          : onlineUsers.has(activeConv.peer?.id)
                          ? 'Online'
                          : 'Tap to chat'}
                      </p>
                    </div>
                  </div>
                  {activeConv.type === 'group' && (
                    <button
                      onClick={() => setGroupSettingsOpen(true)}
                      className="p-2 rounded-full hover:bg-[var(--bg-input)]"
                      title="Group Settings"
                    >
                      <Settings className="w-4 h-4" />
                    </button>
                  )}
                </div>

                {/* Messages Stream */}
                <div className="flex-1 overflow-y-auto p-4 space-y-2.5 bg-[var(--bg-page)]/40">
                  {messages.map((m) => {
                    const mine = m.sender_id === user?.id;
                    return (
                      <div key={m.id} className={`flex flex-col ${mine ? 'items-end' : 'items-start'}`}>
                        <div
                          className={`max-w-[78%] rounded-[18px] px-3.5 py-2 text-[14px] ${
                            mine
                              ? 'bg-[#1877F2] text-white'
                              : 'bg-[var(--bg-surface)] text-[var(--text-primary)] shadow-sm'
                          }`}
                        >
                          {!mine && activeConv.type === 'group' && (
                            <p className="text-[11px] font-bold opacity-80 mb-0.5">{m.sender_name}</p>
                          )}
                          {m.is_pinned && (
                            <p className="text-[11px] font-semibold flex items-center gap-1 opacity-85 mb-0.5">
                              <Pin className="w-3 h-3" /> Pinned
                            </p>
                          )}
                          {m.content && <p className="whitespace-pre-wrap">{m.content}</p>}

                          {(m.attachments || []).map((att, idx) => (
                            <button
                              key={idx}
                              onClick={async () => {
                                if (att.mediaType === 'pdf' || att.media_type === 'pdf') {
                                  setPdfPreview({ file_key: att.fileKey || att.file_key, file_name: att.fileName || att.file_name });
                                } else {
                                  const res = await getSignedFileUrl(att.fileKey || att.file_key, { download: true });
                                  triggerBrowserDownload(res.url, att.fileName || att.file_name);
                                }
                              }}
                              className="mt-1.5 flex items-center gap-1.5 rounded-lg bg-black/15 px-2.5 py-1.5 text-[12px] underline"
                            >
                              <FileText className="w-3.5 h-3.5" />
                              {att.fileName || att.file_name}
                            </button>
                          ))}

                          <div className="flex items-center justify-end gap-1 mt-1 text-[10px] opacity-75">
                            <span>{formatRelativeTime(m.created_at)}</span>
                            {mine && m.readBy?.length > 0 && <CheckCheck className="w-3 h-3" />}
                          </div>
                        </div>
                      </div>
                    );
                  })}
                  <div ref={msgEndRef} />
                </div>

                {/* Pending attachments bar */}
                {chatAttachError && (
                  <div className="px-4 py-1.5 border-t campus-divider bg-[#FA383E]/15 text-[#FA383E] text-[12px] flex items-center justify-between">
                    <span>{chatAttachError}</span>
                    <button type="button" onClick={() => setChatAttachError('')} className="font-bold px-1">
                      ×
                    </button>
                  </div>
                )}
                {chatAttachProgress && (
                  <div className="px-4 py-1.5 border-t campus-divider bg-[#E7F3FF] dark:bg-[#263951] text-[#1877F2] text-[12px] flex items-center justify-between">
                    <span className="truncate">
                      Uploading {chatAttachProgress.current}/{chatAttachProgress.total}: {chatAttachProgress.fileName}
                    </span>
                    <span className="font-semibold ml-2">{chatAttachProgress.percent}%</span>
                  </div>
                )}
                {pendingAttachments.length > 0 && (
                  <div className="px-4 py-1.5 border-t campus-divider flex flex-wrap gap-2 bg-[var(--bg-input)] text-[12px]">
                    {pendingAttachments.map((a, i) => (
                      <span key={i} className="px-2 py-0.5 rounded bg-[var(--bg-surface)]">
                        {a.fileName}
                      </span>
                    ))}
                  </div>
                )}

                {/* Composer */}
                <form onSubmit={handleSendMessage} className="p-2.5 border-t campus-divider flex items-center gap-2">
                  <label
                    className="p-2 rounded-full hover:bg-[var(--bg-input)] cursor-pointer text-[var(--text-secondary)]"
                    title="Attach files (up to 50 MB)"
                  >
                    <Paperclip className="w-5 h-5" />
                    <input
                      type="file"
                      multiple
                      accept="image/*,.pdf,.doc,.docx,.ppt,.pptx,.txt,.md"
                      className="hidden"
                      onChange={(e) => {
                        handleAttachFiles(e.target.files);
                        e.target.value = '';
                      }}
                    />
                  </label>
                  <input
                    type="text"
                    value={msgInput}
                    onChange={(e) => setMsgInput(e.target.value)}
                    placeholder="Type a message..."
                    className="campus-input flex-1 rounded-full px-4 py-2 text-[14px]"
                  />
                  <button
                    type="submit"
                    className="campus-btn-primary w-10 h-10 rounded-full flex items-center justify-center shrink-0"
                    aria-label="Send message"
                  >
                    <Send className="w-4 h-4" />
                  </button>
                </form>
              </>
            )}
          </div>
        </div>
      )}

      {/* ==================== AI STUDY ASSISTANT ==================== */}
      {tab === 'ai' && (
        <div className="flex-1 campus-card rounded-none sm:rounded-b-lg overflow-hidden grid grid-cols-1 md:grid-cols-[280px_1fr] min-h-0 relative">
          {/* Left AI Sidebar: Conversations & Indexed Docs */}
          <aside
            className={`${
              showAiSidebarMobile
                ? 'flex fixed inset-0 z-40 bg-[var(--bg-surface)] md:static md:z-auto'
                : 'hidden md:flex'
            } border-r campus-divider p-3 flex-col gap-3 overflow-y-auto min-h-0`}
          >
            <div className="flex items-center justify-between md:hidden pb-2 border-b campus-divider">
              <span className="font-bold text-[14px] text-[#7C3AED]">Study Context &amp; History</span>
              <button
                type="button"
                onClick={() => setShowAiSidebarMobile(false)}
                className="p-1.5 rounded-full hover:bg-[var(--bg-input)]"
                aria-label="Close sidebar"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <button
              onClick={() => {
                setActiveAiConvId(null);
                setAiMessages([]);
                setShowAiSidebarMobile(false);
              }}
              className="w-full bg-[#7C3AED] hover:bg-[#6D28D9] text-white font-semibold rounded-md py-2 text-[13px] flex items-center justify-center gap-1.5 min-h-[38px]"
            >
              <Plus className="w-4 h-4" /> New Study Chat
            </button>

            <div className="space-y-1">
              <p className="text-[11px] font-bold uppercase text-[var(--text-secondary)] px-1">
                Document RAG Context
              </p>
              <div className="flex gap-1.5">
                <label
                  className="campus-btn-secondary flex-1 py-1.5 px-2 text-[12px] flex items-center justify-center gap-1 cursor-pointer"
                  title="Upload PDF/DOCX up to 50 MB"
                >
                  <Upload className="w-3.5 h-3.5" /> Upload PDF/DOCX
                  <input
                    type="file"
                    accept=".pdf,.doc,.docx,.txt,.md,image/*"
                    className="hidden"
                    onChange={(e) => {
                      handleAiDocumentUpload(e.target.files?.[0]);
                      e.target.value = '';
                    }}
                  />
                </label>
                <button
                  onClick={() => setPasteNoteOpen(true)}
                  className="campus-btn-secondary py-1.5 px-2 text-[12px]"
                >
                  Paste Notes
                </button>
              </div>
              {aiDocUploadStatus && (
                <div className="rounded bg-[#E7F3FF] dark:bg-[#263951] px-2.5 py-1.5 text-[11px] text-[#1877F2] space-y-1">
                  <div className="flex justify-between gap-2">
                    <span className="truncate">Uploading {aiDocUploadStatus.fileName}</span>
                    <span className="font-semibold shrink-0">{aiDocUploadStatus.percent}%</span>
                  </div>
                  <div className="w-full h-1 rounded-full bg-black/10 dark:bg-white/10 overflow-hidden">
                    <div
                      className="h-full bg-[#1877F2] transition-all duration-150"
                      style={{ width: `${aiDocUploadStatus.percent}%` }}
                    />
                  </div>
                </div>
              )}
              {indexedDocs.map((d) => (
                <label key={d.id} className="flex items-center gap-2 text-[12px] p-1.5 rounded bg-[var(--bg-input)]">
                  <input
                    type="checkbox"
                    checked={selectedSourceIds.includes(d.id)}
                    onChange={(e) =>
                      setSelectedSourceIds((prev) =>
                        e.target.checked ? [...prev, d.id] : prev.filter((x) => x !== d.id)
                      )
                    }
                  />
                  <span className="truncate">{d.title}</span>
                </label>
              ))}
              {downloadedNotes.length > 0 && (
                <div className="pt-2 space-y-1">
                  <p className="text-[11px] font-bold uppercase text-[#7C3AED] px-1">
                    Downloaded Notes &amp; PDFs
                  </p>
                  <div className="max-h-40 overflow-y-auto space-y-1">
                    {downloadedNotes.map((dn) => (
                      <label key={dn.id} className="flex items-center gap-2 text-[12px] p-1.5 rounded bg-[var(--bg-input)]">
                        <input
                          type="checkbox"
                          checked={selectedSourceIds.includes(dn.id)}
                          onChange={(e) =>
                            setSelectedSourceIds((prev) =>
                              e.target.checked ? [...prev, dn.id] : prev.filter((x) => x !== dn.id)
                            )
                          }
                        />
                        <span className="truncate" title={dn.file_name}>
                          {dn.title || dn.file_name}
                        </span>
                      </label>
                    ))}
                  </div>
                </div>
              )}
            </div>

            <div className="space-y-1 flex-1">
              <p className="text-[11px] font-bold uppercase text-[var(--text-secondary)] px-1">
                History
              </p>
              {aiConvs.map((c) => (
                <div
                  key={c.id}
                  className={`flex items-center justify-between p-2 rounded-md text-[13px] cursor-pointer ${
                    activeAiConvId === c.id ? 'bg-[#F3E8FF] dark:bg-[#7C3AED]/20 text-[#7C3AED]' : 'hover:bg-[var(--bg-input)]'
                  }`}
                >
                  <button
                    onClick={() => {
                      setActiveAiConvId(c.id);
                      loadAiMessages(c.id);
                      setShowAiSidebarMobile(false);
                    }}
                    className="truncate text-left flex-1 font-medium"
                  >
                    {c.title}
                  </button>
                  <button
                    onClick={async () => {
                      await apiRequest(`/ai/conversations/${c.id}`, { method: 'DELETE' });
                      if (activeAiConvId === c.id) {
                        setActiveAiConvId(null);
                        setAiMessages([]);
                      }
                      loadAiSetup();
                    }}
                    className="p-1 text-[var(--text-secondary)] hover:text-[#FA383E]"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              ))}
            </div>
          </aside>

          {/* Right AI Chat Pane */}
          <div className="flex flex-col min-h-0 min-w-0 relative">
            {/* Active AI Provider Indicator (Managed Only in Profile) */}
            <div className="px-3 sm:px-4 py-2.5 border-b campus-divider bg-[#F3E8FF]/50 dark:bg-[#7C3AED]/10 flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-[12px] flex-wrap min-w-0">
                <button
                  type="button"
                  onClick={() => setShowAiSidebarMobile(true)}
                  className="md:hidden inline-flex items-center gap-1 px-2.5 py-1.5 rounded-full bg-[var(--bg-surface)] font-semibold text-[var(--text-primary)] border campus-divider"
                >
                  <PanelLeft className="w-3.5 h-3.5" />
                  <span>Notes{selectedSourceIds.length > 0 ? ` (${selectedSourceIds.length})` : ''}</span>
                </button>
                {(() => {
                  const activeProv = aiProviders.find((p) => p.isDefault) || aiProviders[0];
                  return (
                    <span className="px-2.5 py-1 rounded-full bg-[var(--bg-surface)] font-semibold text-[#7C3AED] flex items-center gap-1.5 max-w-full truncate">
                      <Sparkles className="w-3.5 h-3.5 shrink-0" />
                      <span className="truncate">
                        {activeProv
                          ? `Profile AI: ${activeProv.providerName} (${activeProv.defaultModel})`
                          : 'Default AI'}
                      </span>
                    </span>
                  );
                })()}
                <Link
                  to="/profile?tab=settings&sub=ai"
                  className="text-[#1877F2] font-semibold hover:underline"
                >
                  Change API Key in Profile
                </Link>
              </div>

              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  disabled={aiLoading}
                  onClick={() => handleQuickSummarize()}
                  className="rounded-full bg-[var(--bg-surface)] hover:bg-[var(--bg-input)] px-3 py-1.5 text-[12px] font-semibold text-[#7C3AED] border border-[#7C3AED]/25 disabled:opacity-50"
                >
                  Summarize
                </button>
                <button
                  type="button"
                  disabled={aiLoading}
                  onClick={() => setQuizModalOpen(true)}
                  className="rounded-full bg-[var(--bg-surface)] hover:bg-[var(--bg-input)] px-3 py-1.5 text-[12px] font-semibold text-[#7C3AED] border border-[#7C3AED]/25 disabled:opacity-50"
                >
                  Quiz / MCQs
                </button>
              </div>
            </div>

            {aiError && (
              <div className="mx-3 sm:mx-4 mt-2 rounded-md bg-[#FA383E]/15 text-[#FA383E] px-3 py-2 text-[13px] flex items-center justify-between gap-2">
                <span>{aiError}</span>
                <button
                  type="button"
                  onClick={() => setAiError('')}
                  className="text-[12px] font-bold px-1.5"
                  aria-label="Dismiss error"
                >
                  ×
                </button>
              </div>
            )}

            <div
              ref={aiScrollRef}
              onScroll={handleAiScroll}
              className="flex-1 overflow-y-auto overflow-x-hidden p-3 sm:p-4 space-y-3 min-w-0"
            >
              {aiMessages.length === 0 ? (
                <div className="text-center py-10 px-4 space-y-3">
                  <Sparkles className="w-10 h-10 text-[#7C3AED] mx-auto" />
                  <h3 className="font-bold text-[17px]">CAMPUS AI Study Assistant</h3>
                  <p className="text-[14px] text-[var(--text-secondary)] max-w-md mx-auto leading-relaxed">
                    Ask study questions, upload PDFs/DOCX for document-grounded answers, generate interactive MCQs, or summarize your notes.
                  </p>
                  <div className="flex flex-wrap justify-center gap-2 pt-2 max-w-lg mx-auto">
                    {[
                      'Explain backpropagation step-by-step with a simple example',
                      'Compare TCP vs UDP in a structured table',
                      'Write a Python binary search function and explain its complexity',
                    ].map((starter) => (
                      <button
                        key={starter}
                        type="button"
                        onClick={() => handleAiSend(null, starter)}
                        className="text-left text-[12px] px-3 py-2 rounded-xl bg-[var(--bg-input)] hover:bg-[#F3E8FF] dark:hover:bg-[#7C3AED]/25 transition-colors border campus-divider"
                      >
                        {starter}
                      </button>
                    ))}
                  </div>
                </div>
              ) : (
                aiMessages.map((m, idx) => (
                  <AIMessageBubble
                    key={m.id}
                    message={m}
                    canRegenerate={m.role === 'assistant' && idx > 0}
                    disabled={aiLoading}
                    onRegenerate={handleRegenerateAi}
                  />
                ))
              )}
              <div ref={aiEndRef} />
            </div>

            {showJumpToLatest && (
              <button
                type="button"
                onClick={() => {
                  aiNearBottomRef.current = true;
                  setShowJumpToLatest(false);
                  scrollAiToBottom('smooth');
                }}
                className="absolute bottom-20 right-5 z-10 rounded-full bg-[var(--bg-surface)] border campus-divider shadow-md px-3 py-1.5 text-[12px] font-semibold text-[#7C3AED] flex items-center gap-1"
              >
                <ChevronDown className="w-3.5 h-3.5" /> Latest
              </button>
            )}

            <form
              onSubmit={handleAiSend}
              className="p-2.5 sm:p-3 border-t campus-divider flex items-center gap-2 bg-[var(--bg-surface)]"
            >
              <input
                type="text"
                value={aiInput}
                onChange={(e) => setAiInput(e.target.value)}
                placeholder="Ask CAMPUS AI a question or request a quiz..."
                className="campus-input flex-1 min-w-0 rounded-full px-4 py-2.5 text-[14px]"
              />
              {aiLoading ? (
                <button
                  type="button"
                  onClick={handleStopAiGeneration}
                  className="bg-[#FA383E] hover:bg-[#e02d33] text-white font-semibold rounded-full px-4 py-2 text-[13px] sm:text-[14px] flex items-center gap-1.5 shrink-0 min-h-[40px]"
                >
                  <Square className="w-3.5 h-3.5 fill-current" /> Stop
                </button>
              ) : (
                <button
                  type="submit"
                  disabled={!aiInput.trim()}
                  className="bg-[#7C3AED] hover:bg-[#6D28D9] disabled:opacity-50 text-white font-semibold rounded-full px-4 sm:px-5 py-2 text-[13px] sm:text-[14px] shrink-0 min-h-[40px]"
                >
                  Ask AI
                </button>
              )}
            </form>
          </div>
        </div>
      )}

      {/* New Direct Chat Modal */}
      {newChatOpen && (
        <div className="fixed inset-0 z-50 bg-black/60 flex items-center justify-center p-4">
          <div className="campus-card w-full max-w-md p-4 space-y-3">
            <div className="flex justify-between items-center">
              <h3 className="font-bold text-[16px]">Start Personal Chat</h3>
              <button onClick={() => setNewChatOpen(false)} className="text-[#1877F2] font-semibold text-[13px]">
                Close
              </button>
            </div>
            {user && (
              <button
                onClick={() => handleStartDirectChat(user.id)}
                className="w-full flex items-center gap-2.5 p-2.5 rounded-md bg-[#E7F3FF]/70 dark:bg-[#263951]/60 hover:opacity-90 text-left"
              >
                <Avatar name={user.fullName} srcKey={user.avatarKey} size={36} />
                <div>
                  <p className="font-semibold text-[14px] text-[#1877F2]">
                    {user.fullName} (You) — Self Chat
                  </p>
                  <p className="text-[12px] text-[var(--text-secondary)]">
                    Message your own account to save notes &amp; files
                  </p>
                </div>
              </button>
            )}
            <div className="flex items-center gap-2 rounded-full bg-[var(--bg-input)] px-3 py-1.5">
              <Search className="w-4 h-4 text-[var(--text-secondary)]" />
              <input
                type="text"
                value={chatUserQuery}
                onChange={(e) => setChatUserQuery(e.target.value)}
                placeholder="Search any account by name or username..."
                className="bg-transparent text-[13px] w-full focus:outline-none"
              />
            </div>
            <div className="space-y-1.5 max-h-72 overflow-y-auto">
              {(chatUserQuery.trim()
                ? searchedUsers.filter((u) => u.id !== user?.id)
                : suggestedUsers
              ).map((u) => (
                <button
                  key={u.id}
                  onClick={() => handleStartDirectChat(u.id)}
                  className="w-full flex items-center gap-2.5 p-2 rounded-md hover:bg-[var(--bg-input)] text-left"
                >
                  <Avatar name={u.full_name} srcKey={u.avatar_key} size={36} />
                  <div>
                    <div className="flex items-center gap-1 font-semibold text-[14px]">
                      {u.full_name} <TeacherBadge isTeacher={u.is_teacher} compact />
                    </div>
                    <p className="text-[12px] text-[var(--text-secondary)]">@{u.username}</p>
                  </div>
                </button>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* New Group Chat Modal */}
      {newGroupOpen && (
        <div className="fixed inset-0 z-50 bg-black/60 flex items-center justify-center p-4">
          <form onSubmit={handleCreateGroup} className="campus-card w-full max-w-md p-5 space-y-3">
            <h3 className="font-bold text-[17px]">Create Study Group</h3>
            <input
              required
              value={groupForm.name}
              onChange={(e) => setGroupForm((g) => ({ ...g, name: e.target.value }))}
              placeholder="Group Name *"
              className="campus-input w-full rounded-md px-3 py-2 text-[14px]"
            />
            <textarea
              rows={2}
              value={groupForm.description}
              onChange={(e) => setGroupForm((g) => ({ ...g, description: e.target.value }))}
              placeholder="Group description"
              className="campus-input w-full rounded-md px-3 py-2 text-[14px]"
            />
            <div className="max-h-40 overflow-y-auto space-y-1 border campus-divider rounded-md p-2">
              {suggestedUsers.map((u) => (
                <label key={u.id} className="flex items-center gap-2 text-[13px] p-1">
                  <input
                    type="checkbox"
                    checked={groupForm.memberIds.includes(u.id)}
                    onChange={(e) =>
                      setGroupForm((g) => ({
                        ...g,
                        memberIds: e.target.checked
                          ? [...g.memberIds, u.id]
                          : g.memberIds.filter((id) => id !== u.id),
                      }))
                    }
                  />
                  <span>{u.full_name} (@{u.username})</span>
                </label>
              ))}
            </div>
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setNewGroupOpen(false)} className="campus-btn-secondary px-4 py-2 text-[13px]">
                Cancel
              </button>
              <button type="submit" className="campus-btn-primary px-4 py-2 text-[13px]">
                Create Group
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Group Settings Modal */}
      {groupSettingsOpen && activeConv && (
        <div className="fixed inset-0 z-50 bg-black/60 flex items-center justify-center p-4">
          <div className="campus-card w-full max-w-md p-5 space-y-3">
            <div className="flex justify-between items-center">
              <h3 className="font-bold text-[17px]">Group Administration</h3>
              <button onClick={() => setGroupSettingsOpen(false)} className="text-[#1877F2] font-semibold text-[13px]">
                Close
              </button>
            </div>
            <label className="flex items-center gap-2 text-[14px]">
              <input
                type="checkbox"
                checked={Boolean(activeConv.only_admins_can_message)}
                onChange={async (e) => {
                  await apiRequest(`/groups/${activeConv.group_id}`, {
                    method: 'PATCH',
                    body: { onlyAdminsCanMessage: e.target.checked },
                  });
                  loadConversations();
                }}
              />
              <span>Only group admins can send messages</span>
            </label>
            <div className="space-y-1.5 max-h-56 overflow-y-auto">
              {(activeConv.members || []).map((m) => (
                <div key={m.id} className="flex items-center justify-between text-[13px] p-1.5 rounded bg-[var(--bg-input)]">
                  <span>{m.fullName} ({m.groupRole})</span>
                  {m.id !== user?.id && (
                    <button
                      onClick={async () => {
                        await apiRequest(`/groups/${activeConv.group_id}/members/${m.id}`, {
                          method: 'PATCH',
                          body: { role: m.groupRole === 'admin' ? 'member' : 'admin' },
                        });
                        loadConversations();
                      }}
                      className="text-[#1877F2] font-semibold"
                    >
                      {m.groupRole === 'admin' ? 'Demote' : 'Make Admin'}
                    </button>
                  )}
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* Paste Study Note for RAG Modal */}
      {pasteNoteOpen && (
        <div className="fixed inset-0 z-50 bg-black/60 flex items-center justify-center p-4">
          <form onSubmit={handleIngestPastedNote} className="campus-card w-full max-w-md p-5 space-y-3">
            <h3 className="font-bold text-[17px]">Index Study Notes for AI RAG</h3>
            <input
              required
              value={pasteNote.title}
              onChange={(e) => setPasteNote((n) => ({ ...n, title: e.target.value }))}
              placeholder="Note Title *"
              className="campus-input w-full rounded-md px-3 py-2 text-[14px]"
            />
            <textarea
              required
              rows={6}
              value={pasteNote.content}
              onChange={(e) => setPasteNote((n) => ({ ...n, content: e.target.value }))}
              placeholder="Paste study text or lecture transcript..."
              className="campus-input w-full rounded-md px-3 py-2 text-[14px]"
            />
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setPasteNoteOpen(false)} className="campus-btn-secondary px-4 py-2 text-[13px]">
                Cancel
              </button>
              <button type="submit" className="bg-[#7C3AED] text-white font-semibold rounded-md px-4 py-2 text-[13px]">
                Index for AI
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Quiz Generator Modal */}
      {quizModalOpen && (
        <div className="fixed inset-0 z-50 bg-black/60 flex items-center justify-center p-4">
          <form onSubmit={handleGenerateQuiz} className="campus-card w-full max-w-md p-5 space-y-3">
            <h3 className="font-bold text-[17px] flex items-center gap-1.5 text-[#7C3AED]">
              <Sparkles className="w-4 h-4" /> Generate Practice MCQs
            </h3>
            <p className="text-[12px] text-[var(--text-secondary)]">
              {selectedSourceIds.length > 0
                ? `Using ${selectedSourceIds.length} selected document source(s) + optional topic.`
                : 'Enter a topic below or select uploaded/downloaded notes in the sidebar.'}
            </p>
            <div>
              <label className="block text-[12px] font-semibold mb-1">Topic / Chapter</label>
              <input
                type="text"
                value={quizConfig.topic}
                onChange={(e) => setQuizConfig((q) => ({ ...q, topic: e.target.value }))}
                placeholder="e.g., Supervised Learning, Operating Systems Deadlocks"
                className="campus-input w-full rounded-md px-3 py-2 text-[14px]"
              />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-[12px] font-semibold mb-1">Question Count</label>
                <select
                  value={quizConfig.questionCount}
                  onChange={(e) =>
                    setQuizConfig((q) => ({ ...q, questionCount: Number(e.target.value) }))
                  }
                  className="campus-input w-full rounded-md px-3 py-2 text-[14px]"
                >
                  <option value={3}>3 Questions</option>
                  <option value={5}>5 Questions</option>
                  <option value={10}>10 Questions</option>
                  <option value={15}>15 Questions</option>
                  <option value={20}>20 Questions</option>
                </select>
              </div>
              <div>
                <label className="block text-[12px] font-semibold mb-1">Difficulty</label>
                <select
                  value={quizConfig.difficulty}
                  onChange={(e) => setQuizConfig((q) => ({ ...q, difficulty: e.target.value }))}
                  className="campus-input w-full rounded-md px-3 py-2 text-[14px]"
                >
                  <option value="easy">Easy</option>
                  <option value="medium">Medium</option>
                  <option value="hard">Hard</option>
                </select>
              </div>
            </div>
            <div className="flex justify-end gap-2 pt-1">
              <button
                type="button"
                onClick={() => setQuizModalOpen(false)}
                className="campus-btn-secondary px-4 py-2 text-[13px]"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="bg-[#7C3AED] hover:bg-[#6D28D9] text-white font-semibold rounded-md px-4 py-2 text-[13px]"
              >
                Generate Quiz
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Summarize Notes Modal (when no document sources are checked) */}
      {summarizeModalOpen && (
        <div className="fixed inset-0 z-50 bg-black/60 flex items-center justify-center p-4">
          <form
            onSubmit={(e) => {
              e.preventDefault();
              handleQuickSummarize(summarizeText);
            }}
            className="campus-card w-full max-w-md p-5 space-y-3"
          >
            <h3 className="font-bold text-[17px] text-[#7C3AED]">Summarize Study Notes</h3>
            <p className="text-[12px] text-[var(--text-secondary)]">
              Paste notes below, or select PDF/DOCX notes in the sidebar first for instant document summarization.
            </p>
            <textarea
              required
              rows={6}
              value={summarizeText}
              onChange={(e) => setSummarizeText(e.target.value)}
              placeholder="Paste lecture notes or textbook excerpt here..."
              className="campus-input w-full rounded-md px-3 py-2 text-[14px]"
            />
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setSummarizeModalOpen(false)}
                className="campus-btn-secondary px-4 py-2 text-[13px]"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="bg-[#7C3AED] hover:bg-[#6D28D9] text-white font-semibold rounded-md px-4 py-2 text-[13px]"
              >
                Summarize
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
    </div>
  );
}
