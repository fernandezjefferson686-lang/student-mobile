import { useState, useEffect, useRef } from "react";
import {
  View, Text, TextInput, TouchableOpacity, StyleSheet,
  FlatList, ScrollView, KeyboardAvoidingView, Platform,
  ActivityIndicator, StatusBar, AppState, Image, Modal,
  Alert, ActionSheetIOS, Linking,
} from "react-native";
import * as ImagePicker from "expo-image-picker";
import * as DocumentPicker from "expo-document-picker";
import { Audio } from "expo-av";
import { useVideoPlayer, VideoView } from "expo-video"; // FIX: expo-video replaces expo-av Video
import api from "../services/api";

const POLL_MS    = 3000;
const POLL_BG_MS = 30000;

const buildPicUrl = picPath => {
  if (!picPath) return null;
  if (picPath.startsWith("http")) return picPath;
  const cleanPath = picPath.replace(/^\/+/, "").replace(/^storage\//, "");
  const base = Platform.OS === "web"
    ? "http://localhost:8000/storage"
    : "http://10.44.227.240:8000/storage";
  return `${base}/${cleanPath}?t=${Date.now()}`;
};

const getInitials = n =>
  (n || "?").split(" ").map(p => p[0]).join("").toUpperCase().slice(0, 2);

const fmtTime = iso => {
  if (!iso) return "";
  if (iso.includes("•")) return iso.split("•")[1]?.trim() || "";
  const d = new Date(iso);
  if (isNaN(d)) return "";
  return d.toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" });
};

const fmtDay = iso => {
  if (!iso) return "";
  const d   = new Date(iso);
  const now = new Date();
  if (isNaN(d)) return "";
  const diff = Math.floor((now - d) / 86400000);
  if (diff === 0) return "Today";
  if (diff === 1) return "Yesterday";
  return d.toLocaleDateString("en-US", { month: "short", day: "numeric" });
};

const buildConversations = (msgs = []) => {
  const map = {};
  msgs.forEach(m => {
    const otherId   = m.sender_type === "user" ? m.receiver_id : m.sender_id;
    const otherName = m.sender_type !== "user" && m.from && m.from !== "You" ? m.from : "Counselor";
    if (!map[otherId]) {
      map[otherId] = { id: otherId, name: otherName, initials: getInitials(otherName), avatar: null, thread: [], unread: 0 };
    }
    if (m.sender_type !== "user" && m.from && m.from !== "You") {
      map[otherId].name     = m.from;
      map[otherId].initials = getInitials(m.from);
      if (m.sender_avatar) map[otherId].avatar = m.sender_avatar;
    }
    map[otherId].thread.push(m);
    if (!m.is_read && m.sender_type !== "user") map[otherId].unread++;
  });
  return Object.values(map)
    .map(c => ({ ...c, thread: [...c.thread].sort((a, b) => new Date(a.created_at) - new Date(b.created_at)) }))
    .sort((a, b) => {
      const at = a.thread[a.thread.length - 1]?.created_at || 0;
      const bt = b.thread[b.thread.length - 1]?.created_at || 0;
      return new Date(bt) - new Date(at);
    });
};

const getMimeType = (uri = "", declaredType = "file") => {
  const lower = uri.toLowerCase();
  if (lower.endsWith(".mov"))  return "video/quicktime";
  if (lower.endsWith(".mp4"))  return "video/mp4";
  if (lower.endsWith(".m4v"))  return "video/x-m4v";
  if (lower.endsWith(".avi"))  return "video/x-msvideo";
  if (lower.endsWith(".mkv"))  return "video/x-matroska";
  if (lower.endsWith(".webm")) return "video/webm";
  if (lower.endsWith(".3gp"))  return "video/3gpp";
  if (lower.endsWith(".m4a"))  return "audio/x-m4a";
  if (lower.endsWith(".mp3"))  return "audio/mpeg";
  if (lower.endsWith(".wav"))  return "audio/wav";
  if (lower.endsWith(".aac"))  return "audio/aac";
  if (lower.endsWith(".ogg"))  return "audio/ogg";
  if (lower.endsWith(".caf"))  return "audio/x-caf";
  if (lower.endsWith(".jpg") || lower.endsWith(".jpeg")) return "image/jpeg";
  if (lower.endsWith(".png"))  return "image/png";
  if (lower.endsWith(".gif"))  return "image/gif";
  if (lower.endsWith(".webp")) return "image/webp";
  if (lower.endsWith(".heic")) return "image/heic";
  if (lower.endsWith(".heif")) return "image/heif";
  if (declaredType === "video") return "video/mp4";
  if (declaredType === "voice") return "audio/m4a";
  if (declaredType === "image") return "image/jpeg";
  return "application/octet-stream";
};

const getFileName = (uri = "", declaredType = "file", suggestedName = "") => {
  if (suggestedName) return suggestedName;
  const parts = uri.split("/");
  const last  = parts[parts.length - 1] || "";
  const clean = last.split("?")[0];
  if (clean && clean.includes(".")) return clean;
  const ts = Date.now();
  if (declaredType === "video") return `video_${ts}.mp4`;
  if (declaredType === "voice") return `voice_${ts}.m4a`;
  if (declaredType === "image") return `photo_${ts}.jpg`;
  return `file_${ts}`;
};

// ─── Date Separator ────────────────────────────────────────────
const DateSep = ({ label }) => (
  <View style={S.dateSep}>
    <View style={S.dateSepLine}/>
    <Text style={S.dateSepText}>{label}</Text>
    <View style={S.dateSepLine}/>
  </View>
);

// ─── Voice Player ──────────────────────────────────────────────
const VoicePlayer = ({ uri, mine }) => {
  const soundRef  = useRef(null);
  const [playing, setPlaying] = useState(false);
  const [pos,     setPos]     = useState(0);
  const [dur,     setDur]     = useState(0);

  useEffect(() => () => { soundRef.current?.unloadAsync(); }, []);

  const toggle = async () => {
    try {
      if (!soundRef.current) {
        await Audio.setAudioModeAsync({ playsInSilentModeIOS: true });
        const { sound } = await Audio.Sound.createAsync(
          { uri },
          { shouldPlay: true },
          status => {
            if (status.isLoaded) {
              setPos(status.positionMillis || 0);
              setDur(status.durationMillis || 0);
              if (status.didJustFinish) { setPlaying(false); setPos(0); }
            }
          }
        );
        soundRef.current = sound;
        setPlaying(true);
      } else {
        const status = await soundRef.current.getStatusAsync();
        if (status.isPlaying) {
          await soundRef.current.pauseAsync();
          setPlaying(false);
        } else {
          await soundRef.current.playAsync();
          setPlaying(true);
        }
      }
    } catch { Alert.alert("Error", "Could not play audio."); }
  };

  const fmtMs = ms => {
    const s = Math.floor((ms || 0) / 1000);
    return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
  };

  const progress = dur > 0 ? pos / dur : 0;

  return (
    <View style={[S.voicePlayer, mine && S.voicePlayerMine]}>
      <TouchableOpacity onPress={toggle} style={S.voicePlayBtn} activeOpacity={0.8}>
        <Text style={{ fontSize: 18, color: mine ? "#fff" : "#1e3a5f" }}>
          {playing ? "⏸" : "▶"}
        </Text>
      </TouchableOpacity>
      <View style={{ flex: 1 }}>
        <View style={S.voiceBar}>
          <View style={[S.voiceBarFill, { width: `${Math.round(progress * 100)}%`, backgroundColor: mine ? "rgba(255,255,255,0.8)" : "#2563eb" }]} />
        </View>
        <Text style={[S.voiceTime, mine && { color: "rgba(255,255,255,0.7)" }]}>
          {fmtMs(pos)} / {fmtMs(dur)}
        </Text>
      </View>
      <Text style={{ fontSize: 18 }}>🎤</Text>
    </View>
  );
};

// ─── Video Player ──────────────────────────────────────────────
// FIX: Uses expo-video (useVideoPlayer + VideoView) instead of
// deprecated expo-av Video component. Works with H.264 MP4 files
// converted by FFmpeg on the server.
const VideoPlayer = ({ uri }) => {
  const [showFull, setShowFull] = useState(false);

  const resolvedUri = !uri
    ? null
    : uri.startsWith("http") || uri.startsWith("file://") || uri.startsWith("content://")
      ? uri
      : buildPicUrl(uri);

  // Player for thumbnail (muted, paused)
  const thumbPlayer = useVideoPlayer(resolvedUri || "", p => {
    p.muted = true;
    p.pause();
  });

  // Player for fullscreen (with audio, plays)
  const fullPlayer = useVideoPlayer(resolvedUri || "", p => {
    p.muted = false;
    if (showFull) p.play();
  });

  useEffect(() => {
    if (showFull) {
      fullPlayer.play();
    } else {
      fullPlayer.pause();
    }
  }, [showFull]);

  if (!resolvedUri) return (
    <View style={[S.videoThumb, { alignItems: "center", justifyContent: "center" }]}>
      <Text style={{ fontSize: 28 }}>🎬</Text>
      <Text style={{ fontSize: 11, color: "rgba(255,255,255,0.5)", marginTop: 4 }}>Video unavailable</Text>
    </View>
  );

  return (
    <>
      {/* Thumbnail */}
      <TouchableOpacity onPress={() => setShowFull(true)} activeOpacity={0.9}>
        <View style={S.videoThumb}>
          <VideoView
            player={thumbPlayer}
            style={{ width: "100%", height: "100%", borderRadius: 12 }}
            contentFit="cover"
            nativeControls={false}
          />
          <View style={S.videoPlayOverlay}>
            <View style={S.videoPlayBtn}>
              <Text style={{ fontSize: 22, color: "#1e293b", paddingLeft: 2 }}>▶</Text>
            </View>
          </View>
        </View>
      </TouchableOpacity>

      {/* Fullscreen modal */}
      <Modal visible={showFull} transparent animationType="fade" onRequestClose={() => setShowFull(false)}>
        <View style={S.videoModal}>
          <VideoView
            player={fullPlayer}
            style={{ width: "100%", height: 320 }}
            contentFit="contain"
            nativeControls={true}
          />
          <TouchableOpacity style={S.videoModalClose} onPress={() => setShowFull(false)}>
            <Text style={{ color: "#fff", fontWeight: "700", fontSize: 15 }}>✕  Close</Text>
          </TouchableOpacity>
        </View>
      </Modal>
    </>
  );
};

// ─── Message Bubble ────────────────────────────────────────────
const Bubble = ({ msg, prevMsg, initials, avatarUrl, onLongPress, onAvatarPress }) => {
  const mine    = msg.sender_type === "user";
  const showDay = !prevMsg || fmtDay(msg.created_at) !== fmtDay(prevMsg?.created_at);
  const isImage = msg.attachment_type === "image";
  const isFile  = msg.attachment_type === "file";
  const isVoice = msg.attachment_type === "voice";
  const isVideo = msg.attachment_type === "video";

  const attUrl = msg.attachment_url
    ? (msg.attachment_url.startsWith("http") ||
       msg.attachment_url.startsWith("file://") ||
       msg.attachment_url.startsWith("content://")
        ? msg.attachment_url
        : buildPicUrl(msg.attachment_url))
    : null;

  return (
    <>
      {showDay && <DateSep label={fmtDay(msg.created_at || msg.time)}/>}
      <TouchableOpacity
        onLongPress={() => onLongPress && onLongPress(msg)}
        activeOpacity={0.85}
        style={[S.bubbleRow, mine && S.bubbleRowMine]}
      >
        {!mine && (
          <TouchableOpacity onPress={onAvatarPress} activeOpacity={0.8}>
            {avatarUrl
              ? <Image source={{ uri: avatarUrl }} style={S.miniAvatarImg} />
              : <View style={S.miniAvatar}><Text style={S.miniAvatarText}>{initials}</Text></View>
            }
          </TouchableOpacity>
        )}
        <View style={{ maxWidth: "78%" }}>
          {msg.deleted ? (
            <View style={[S.bubble, mine ? S.bubbleMine : S.bubbleOther, { opacity: 0.5 }]}>
              <Text style={[S.bubbleText, mine && { color: "#fff" }, { fontStyle: "italic" }]}>🚫 Message deleted</Text>
            </View>
          ) : (
            <View style={[
              S.bubble,
              mine ? S.bubbleMine : S.bubbleOther,
              msg._pending && { opacity: 0.55 },
              (isImage || isVideo) && { padding: 4 },
            ]}>
              {isImage && attUrl && (
                <Image source={{ uri: attUrl }} style={S.attachImage} resizeMode="cover" />
              )}
              {isVideo && attUrl && <VideoPlayer uri={attUrl} />}
              {isFile && (
                <TouchableOpacity
                  style={S.attachFile}
                  onPress={() => attUrl && Linking.openURL(attUrl)}
                  activeOpacity={0.8}
                >
                  <Text style={{ fontSize: 24 }}>📄</Text>
                  <View style={{ flex: 1 }}>
                    <Text style={[S.bubbleText, mine && { color: "#fff" }]} numberOfLines={1}>
                      {msg.attachment_name || "File"}
                    </Text>
                    <Text style={{ fontSize: 10, color: mine ? "rgba(255,255,255,0.6)" : "#94a3b8" }}>
                      Tap to open
                    </Text>
                  </View>
                </TouchableOpacity>
              )}
              {isVoice && attUrl && <VoicePlayer uri={attUrl} mine={mine} />}
              {!!msg.body && (
                <Text style={[S.bubbleText, mine && { color: "#fff" }, (isImage || isVideo || isFile || isVoice) && { marginTop: 6 }]}>
                  {msg.body}
                  {msg.edited && <Text style={{ fontSize: 10, opacity: 0.6 }}> (edited)</Text>}
                </Text>
              )}
            </View>
          )}
          <Text style={[S.msgTime, { textAlign: mine ? "right" : "left" }]}>
            {fmtTime(msg.created_at || msg.time)}
            {mine && (msg._pending ? "  ⏳" : "  ✓")}
          </Text>
        </View>
      </TouchableOpacity>
    </>
  );
};

// ─── Counselor Profile Modal ───────────────────────────────────
const CounselorModal = ({ visible, counselor, onClose }) => {
  if (!counselor) return null;
  const avatarUrl = buildPicUrl(counselor.avatar || counselor.profile_pic);
  const initials  = getInitials(counselor.name);
  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
      <TouchableOpacity style={S.modalOverlay} activeOpacity={1} onPress={onClose}>
        <View style={S.counselorModal} onStartShouldSetResponder={() => true}>
          <View style={S.counselorModalDragBar} />
          <View style={S.counselorModalHero}>
            {avatarUrl
              ? <Image source={{ uri: avatarUrl }} style={S.counselorModalAvatar} />
              : <View style={S.counselorModalAvatarFallback}><Text style={S.counselorModalInitials}>{initials}</Text></View>
            }
            <View style={S.counselorOnlineBadge} />
          </View>
          <Text style={S.counselorModalName}>{counselor.name}</Text>
          <Text style={S.counselorModalRole}>{counselor.role || "Guidance Counselor"}</Text>
          <View style={S.counselorModalDivider} />
          <View style={S.counselorModalInfo}>
            {!!counselor.department && <View style={S.counselorModalRow}><Text style={S.counselorModalIcon}>🏢</Text><Text style={S.counselorModalText}>{counselor.department}</Text></View>}
            {!!counselor.office    && <View style={S.counselorModalRow}><Text style={S.counselorModalIcon}>📍</Text><Text style={S.counselorModalText}>{counselor.office}</Text></View>}
            {!!counselor.schedule  && <View style={S.counselorModalRow}><Text style={S.counselorModalIcon}>🕐</Text><Text style={S.counselorModalText}>{counselor.schedule}</Text></View>}
            {!!counselor.email     && <View style={S.counselorModalRow}><Text style={S.counselorModalIcon}>✉️</Text><Text style={S.counselorModalText}>{counselor.email}</Text></View>}
            {!!counselor.phone     && <View style={S.counselorModalRow}><Text style={S.counselorModalIcon}>📞</Text><Text style={S.counselorModalText}>{counselor.phone}</Text></View>}
            {!!counselor.bio       && <View style={[S.counselorModalRow, { marginTop: 4 }]}><Text style={S.counselorModalIcon}>💬</Text><Text style={[S.counselorModalText, { fontStyle: "italic", color: "#64748b" }]}>{counselor.bio}</Text></View>}
          </View>
          <View style={S.counselorAvailChip}><Text style={S.counselorAvailText}>● Available for sessions</Text></View>
          <TouchableOpacity style={S.counselorModalClose} onPress={onClose} activeOpacity={0.8}>
            <Text style={S.counselorModalCloseText}>Close</Text>
          </TouchableOpacity>
        </View>
      </TouchableOpacity>
    </Modal>
  );
};

// ─── Edit Modal ────────────────────────────────────────────────
const EditModal = ({ visible, message, onSave, onClose }) => {
  const [editText, setEditText] = useState(message?.body || "");
  useEffect(() => { setEditText(message?.body || ""); }, [message]);
  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onClose}>
      <View style={S.editOverlay}>
        <View style={S.editModal}>
          <Text style={S.editModalTitle}>Edit Message</Text>
          <TextInput style={S.editInput} value={editText} onChangeText={setEditText} multiline autoFocus />
          <View style={S.editModalActions}>
            <TouchableOpacity style={S.editCancelBtn} onPress={onClose}><Text style={S.editCancelText}>Cancel</Text></TouchableOpacity>
            <TouchableOpacity style={S.editSaveBtn} onPress={() => onSave(editText)}><Text style={S.editSaveText}>Save</Text></TouchableOpacity>
          </View>
        </View>
      </View>
    </Modal>
  );
};

// ─── Main Screen ───────────────────────────────────────────────
export default function MessagesScreen() {
  const [conversations,      setConversations]      = useState([]);
  const [counselors,         setCounselors]         = useState([]);
  const [counselorProfiles,  setCounselorProfiles]  = useState({});
  const [activeConvo,        setActiveConvo]        = useState(null);
  const [view,               setView]               = useState("list");
  const [text,               setText]               = useState("");
  const [sending,            setSending]            = useState(false);
  const [loading,            setLoading]            = useState(true);
  const [newRecvId,          setNewRecvId]          = useState("");
  const [newBody,            setNewBody]            = useState("");
  const [showCounselorModal, setShowCounselorModal] = useState(false);
  const [activeCounselor,    setActiveCounselor]    = useState(null);
  const [editMsg,            setEditMsg]            = useState(null);
  const [showEditModal,      setShowEditModal]      = useState(false);
  const [showAttachMenu,     setShowAttachMenu]     = useState(false);
  const [recording,          setRecording]          = useState(null);
  const [isRecording,        setIsRecording]        = useState(false);

  const flatListRef    = useRef(null);
  const pollRef        = useRef(null);
  const activeConvoRef = useRef(null);
  const lastMsgIdRef   = useRef(null);
  const appStateRef    = useRef(AppState.currentState);

  useEffect(() => { activeConvoRef.current = activeConvo; }, [activeConvo]);

  const fetchMessages = async (silent = true) => {
    try {
      const res    = await api.get("/user/messages");
      const msgs   = res.data?.messages || res.data || [];
      const convos = buildConversations(msgs);
      setConversations(convos);
      const cur = activeConvoRef.current;
      if (cur) {
        const fresh = convos.find(c => c.id === cur.id);
        if (fresh) {
          const lastId = fresh.thread[fresh.thread.length - 1]?.id;
          if (lastId && lastId !== lastMsgIdRef.current) {
            lastMsgIdRef.current = lastId;
            setActiveConvo(fresh);
            setTimeout(() => flatListRef.current?.scrollToEnd({ animated: true }), 100);
          }
        }
      }
    } catch {}
    finally { if (!silent) setLoading(false); }
  };

  const startPoll = (fast = true) => {
    clearInterval(pollRef.current);
    pollRef.current = setInterval(() => fetchMessages(true), fast ? POLL_MS : POLL_BG_MS);
  };

  useEffect(() => {
    fetchMessages(false);
    startPoll(true);
    api.get("/user/counselors").then(r => {
      const list = r.data?.counselors || [];
      setCounselors(list);
      const map = {};
      list.forEach(c => { map[c.id] = c; });
      setCounselorProfiles(map);
    }).catch(() => {});
    api.get("/counselor/profile").then(r => {
      const p = r.data?.counselor || r.data;
      if (p?.id) setCounselorProfiles(prev => ({ ...prev, [p.id]: p }));
    }).catch(() => {});
    const sub = AppState.addEventListener("change", next => {
      appStateRef.current = next;
      if (next === "active") { fetchMessages(true); startPoll(true); }
      else startPoll(false);
    });
    return () => { clearInterval(pollRef.current); sub.remove(); };
  }, []);

  const openConvo = async convo => {
    setActiveConvo(convo); setView("chat"); setText("");
    lastMsgIdRef.current = convo.thread[convo.thread.length - 1]?.id || null;
    for (const m of convo.thread.filter(x => !x.is_read && x.sender_type !== "user")) {
      api.get(`/user/messages/${m.id}`).catch(() => {});
    }
    setConversations(prev =>
      prev.map(c => c.id === convo.id ? { ...c, unread: 0, thread: c.thread.map(m => ({ ...m, is_read: true })) } : c)
    );
    setTimeout(() => flatListRef.current?.scrollToEnd({ animated: false }), 200);
  };

  const openCounselorProfile = convo => {
    const profile = counselorProfiles[convo?.id] || {};
    setActiveCounselor({
      name:       profile.name        || convo?.name || "Counselor",
      role:       profile.role        || "Guidance Counselor",
      department: profile.department  || "",
      office:     profile.office      || "",
      schedule:   profile.schedule    || "",
      email:      profile.email       || "",
      phone:      profile.phone       || "",
      bio:        profile.bio         || "",
      avatar:     profile.profile_pic || profile.avatar || convo?.avatar || null,
    });
    setShowCounselorModal(true);
  };

  const sendReply = async () => {
    if (!text.trim() || !activeConvo || sending) return;
    setSending(true);
    const body = text.trim(); setText("");
    const tempId = `temp_${Date.now()}`;
    const temp   = { id: tempId, sender_type: "user", from: "You", body, is_read: true, created_at: new Date().toISOString(), _pending: true };
    const addTemp = c => ({ ...c, thread: [...c.thread, temp] });
    setConversations(prev => prev.map(c => c.id === activeConvo.id ? addTemp(c) : c));
    setActiveConvo(prev => addTemp(prev));
    setTimeout(() => flatListRef.current?.scrollToEnd({ animated: true }), 80);
    try {
      await api.post("/user/messages", { receiver_id: activeConvo.id, subject: "Message", body });
      await fetchMessages(true);
    } catch { setText(body); }
    finally { setSending(false); }
  };

  const handleLongPress = msg => {
    if (msg.sender_type !== "user" || msg.deleted) return;
    if (Platform.OS === "ios") {
      ActionSheetIOS.showActionSheetWithOptions(
        { options: ["Edit Message", "Delete Message", "Cancel"], cancelButtonIndex: 2, destructiveButtonIndex: 1 },
        i => {
          if (i === 0) { setEditMsg(msg); setShowEditModal(true); }
          if (i === 1) confirmDelete(msg);
        }
      );
    } else {
      Alert.alert("Message Options", "", [
        { text: "✏️ Edit",   onPress: () => { setEditMsg(msg); setShowEditModal(true); } },
        { text: "🗑️ Delete", style: "destructive", onPress: () => confirmDelete(msg) },
        { text: "Cancel",   style: "cancel" },
      ]);
    }
  };

  const confirmDelete = msg => {
    Alert.alert("Delete Message", "This cannot be undone.", [
      { text: "Cancel", style: "cancel" },
      { text: "Delete", style: "destructive", onPress: () => handleDeleteMsg(msg) },
    ]);
  };

  const handleDeleteMsg = async msg => {
    try {
      await api.delete(`/user/messages/${msg.id}`);
      const mark = m => m.id === msg.id ? { ...m, deleted: true, body: "" } : m;
      setConversations(prev => prev.map(c => c.id === activeConvo?.id ? { ...c, thread: c.thread.map(mark) } : c));
      setActiveConvo(prev => prev ? { ...prev, thread: prev.thread.map(mark) } : prev);
    } catch { Alert.alert("Error", "Could not delete message."); }
  };

  const handleEditSave = async newBody => {
    if (!editMsg || !newBody.trim()) return;
    setShowEditModal(false);
    try {
      await api.put(`/user/messages/${editMsg.id}`, { body: newBody });
      const update = m => m.id === editMsg.id ? { ...m, body: newBody, edited: true } : m;
      setConversations(prev => prev.map(c => c.id === activeConvo?.id ? { ...c, thread: c.thread.map(update) } : c));
      setActiveConvo(prev => prev ? { ...prev, thread: prev.thread.map(update) } : prev);
    } catch { Alert.alert("Error", "Could not edit message."); }
    setEditMsg(null);
  };

  const sendAttachment = async (uri, type, name) => {
    if (!activeConvo) return;
    setSending(true);

    const resolvedName = getFileName(uri, type, name);
    const resolvedMime = getMimeType(uri, type);

    const tempId = `temp_${Date.now()}`;
    const temp   = {
      id: tempId, sender_type: "user", from: "You", body: "",
      attachment_type: type,
      attachment_url: uri,
      attachment_name: resolvedName,
      is_read: true, created_at: new Date().toISOString(), _pending: true,
    };
    const addTemp = c => ({ ...c, thread: [...c.thread, temp] });
    setConversations(prev => prev.map(c => c.id === activeConvo.id ? addTemp(c) : c));
    setActiveConvo(prev => addTemp(prev));
    setTimeout(() => flatListRef.current?.scrollToEnd({ animated: true }), 80);

    try {
      const formData = new FormData();
      formData.append("receiver_id",     String(activeConvo.id));
      formData.append("subject",         "Attachment");
      formData.append("body",            "");
      formData.append("attachment_type", type);
      formData.append("attachment", {
        uri,
        name: resolvedName,
        type: resolvedMime,
      });
      await api.post("/user/messages", formData, {
        headers: { "Content-Type": "multipart/form-data" },
        timeout: 120000,
      });
      await fetchMessages(true);
    } catch (err) {
      const removeTemp = c => ({ ...c, thread: c.thread.filter(m => m.id !== tempId) });
      setConversations(prev => prev.map(c => c.id === activeConvo.id ? removeTemp(c) : c));
      setActiveConvo(prev => prev ? removeTemp(prev) : prev);
      Alert.alert("Error", "Could not send attachment. Please try again.");
    } finally { setSending(false); }
  };

  // FIX: Updated to use ['images'] instead of deprecated MediaTypeOptions
  const pickImage = async (fromCamera = false) => {
    setShowAttachMenu(false);
    try {
      let result;
      if (fromCamera) {
        const { granted } = await ImagePicker.requestCameraPermissionsAsync();
        if (!granted) { Alert.alert("Permission required", "Camera access is needed."); return; }
        result = await ImagePicker.launchCameraAsync({
          mediaTypes: ['images'],   // FIX: replaces MediaTypeOptions.Images
          quality: 0.85,
        });
      } else {
        const { granted } = await ImagePicker.requestMediaLibraryPermissionsAsync();
        if (!granted) { Alert.alert("Permission required", "Photo library access is needed."); return; }
        result = await ImagePicker.launchImageLibraryAsync({
          mediaTypes: ['images'],   // FIX: replaces MediaTypeOptions.Images
          quality: 0.85,
        });
      }
      if (!result.canceled && result.assets?.[0]) {
        const asset = result.assets[0];
        await sendAttachment(asset.uri, "image", asset.fileName || `photo_${Date.now()}.jpg`);
      }
    } catch (e) { Alert.alert("Error", "Could not open image picker."); }
  };

  // FIX: Updated to use ['videos'] instead of deprecated MediaTypeOptions
  const pickVideo = async (fromCamera = false) => {
    setShowAttachMenu(false);
    try {
      let result;
      if (fromCamera) {
        const camPerm = await ImagePicker.requestCameraPermissionsAsync();
        if (!camPerm.granted) { Alert.alert("Permission required", "Camera access is needed to record video."); return; }
        result = await ImagePicker.launchCameraAsync({
          mediaTypes: ['videos'],   // FIX: replaces MediaTypeOptions.Videos
          videoMaxDuration: 120,
        });
      } else {
        const libPerm = await ImagePicker.requestMediaLibraryPermissionsAsync();
        if (!libPerm.granted) { Alert.alert("Permission required", "Photo library access is needed."); return; }
        result = await ImagePicker.launchImageLibraryAsync({
          mediaTypes: ['videos'],   // FIX: replaces MediaTypeOptions.Videos
        });
      }
      if (!result.canceled && result.assets?.[0]) {
        const asset   = result.assets[0];
        const uri     = asset.uri;
        const uriLow  = uri.toLowerCase();
        const ext     = uriLow.endsWith(".mov") ? ".mov"
                      : uriLow.endsWith(".mp4") ? ".mp4"
                      : uriLow.endsWith(".m4v") ? ".m4v"
                      : ".mp4";
        const fileName = asset.fileName || `video_${Date.now()}${ext}`;
        await sendAttachment(uri, "video", fileName);
      }
    } catch (e) { Alert.alert("Error", "Could not open video picker."); }
  };

  const pickFile = async () => {
    setShowAttachMenu(false);
    try {
      const result = await DocumentPicker.getDocumentAsync({
        type: "*/*",
        copyToCacheDirectory: true,
        multiple: false,
      });
      if (result.canceled) return;
      if (result.assets && result.assets.length > 0) {
        const asset = result.assets[0];
        await sendAttachment(asset.uri, "file", asset.name || `file_${Date.now()}`);
      } else if (result.type === "success") {
        await sendAttachment(result.uri, "file", result.name || `file_${Date.now()}`);
      }
    } catch (e) { /* user cancelled */ }
  };

  const startRecording = async () => {
    try {
      const { granted } = await Audio.requestPermissionsAsync();
      if (!granted) { Alert.alert("Permission required", "Microphone access is needed."); return; }
      await Audio.setAudioModeAsync({ allowsRecordingIOS: true, playsInSilentModeIOS: true });
      const { recording: rec } = await Audio.Recording.createAsync({
        ...Audio.RecordingOptionsPresets.HIGH_QUALITY,
        android: {
          ...Audio.RecordingOptionsPresets.HIGH_QUALITY.android,
          extension: ".m4a",
          outputFormat: Audio.AndroidOutputFormat.MPEG_4,
          audioEncoder: Audio.AndroidAudioEncoder.AAC,
        },
        ios: {
          ...Audio.RecordingOptionsPresets.HIGH_QUALITY.ios,
          extension: ".m4a",
          outputFormat: Audio.IOSOutputFormat.MPEG4AAC,
          audioQuality: Audio.IOSAudioQuality.HIGH,
          sampleRate: 44100,
          numberOfChannels: 1,
          bitRate: 128000,
        },
      });
      setRecording(rec);
      setIsRecording(true);
    } catch (e) { Alert.alert("Error", "Could not start recording."); }
  };

  const stopRecording = async () => {
    if (!recording) return;
    setIsRecording(false);
    try {
      await recording.stopAndUnloadAsync();
      const uri = recording.getURI();
      setRecording(null);
      if (uri) {
        const fileName = `voice_${Date.now()}.m4a`;
        await sendAttachment(uri, "voice", fileName);
      }
    } catch { setRecording(null); }
  };

  const sendNew = async () => {
    if (!newRecvId || !newBody.trim() || sending) return;
    setSending(true);
    try {
      await api.post("/user/messages", { receiver_id: newRecvId, subject: "Message", body: newBody });
      setNewBody(""); setNewRecvId("");
      await fetchMessages(true);
      setView("list");
    } catch {}
    finally { setSending(false); }
  };

  const totalUnread = conversations.reduce((s, c) => s + c.unread, 0);

  // ══════════ VIEW: LIST ══════════
  if (view === "list") return (
    <View style={{ flex: 1, backgroundColor: "#f8fafc" }}>
      <View style={S.header}>
        <Text style={S.headerTitle}>💬 Messages{totalUnread > 0 ? `  (${totalUnread})` : ""}</Text>
        <TouchableOpacity style={S.composeBtn} onPress={() => setView("compose")}>
          <Text style={{ color: "#fff", fontSize: 18 }}>✏️</Text>
        </TouchableOpacity>
      </View>
      {loading ? (
        <View style={{ flex: 1, alignItems: "center", justifyContent: "center" }}>
          <ActivityIndicator color="#1e3a5f" size="large"/>
          <Text style={{ color: "#94a3b8", marginTop: 10 }}>Loading messages…</Text>
        </View>
      ) : conversations.length === 0 ? (
        <View style={S.empty}>
          <Text style={{ fontSize: 52, marginBottom: 12 }}>💬</Text>
          <Text style={S.emptyTitle}>No conversations yet</Text>
          <Text style={S.emptySub}>Start a conversation with your counselor</Text>
          <TouchableOpacity style={S.emptyBtn} onPress={() => setView("compose")}>
            <Text style={S.emptyBtnText}>✏️ New Message</Text>
          </TouchableOpacity>
        </View>
      ) : (
        <FlatList
          data={conversations}
          keyExtractor={c => String(c.id)}
          renderItem={({ item: c }) => {
            const last      = c.thread[c.thread.length - 1];
            const preview   = last
              ? `${last.sender_type === "user" ? "You: " : ""}${last.attachment_type ? `📎 ${last.attachment_type}` : last.body?.slice(0, 50) || ""}`
              : "";
            const profile   = counselorProfiles[c.id] || {};
            const avatarUrl = buildPicUrl(profile.profile_pic || profile.avatar || c.avatar);
            return (
              <TouchableOpacity style={[S.convoRow, c.unread > 0 && S.convoRowUnread]} onPress={() => openConvo(c)} activeOpacity={0.75}>
                <TouchableOpacity style={S.convoAvatarWrap} onPress={() => openCounselorProfile(c)} activeOpacity={0.8}>
                  {avatarUrl
                    ? <Image source={{ uri: avatarUrl }} style={S.convoAvatarImg} />
                    : <View style={S.convoAvatar}><Text style={S.convoAvatarText}>{c.initials}</Text></View>
                  }
                  {c.unread > 0 && <View style={S.unreadBadge}><Text style={S.unreadBadgeText}>{c.unread}</Text></View>}
                </TouchableOpacity>
                <View style={{ flex: 1 }}>
                  <View style={{ flexDirection: "row", justifyContent: "space-between", marginBottom: 3 }}>
                    <Text style={[S.convoName, c.unread > 0 && { fontWeight: "800" }]}>{c.name}</Text>
                    <Text style={S.convoTime}>{fmtTime(last?.created_at || last?.time)}</Text>
                  </View>
                  <Text style={[S.convoPreview, c.unread > 0 && S.convoPreviewUnread]} numberOfLines={1}>{preview}</Text>
                </View>
              </TouchableOpacity>
            );
          }}
        />
      )}
      <CounselorModal visible={showCounselorModal} counselor={activeCounselor} onClose={() => setShowCounselorModal(false)} />
    </View>
  );

  // ══════════ VIEW: COMPOSE ══════════
  if (view === "compose") return (
    <KeyboardAvoidingView style={{ flex: 1, backgroundColor: "#f8fafc" }} behavior={Platform.OS === "ios" ? "padding" : "height"} keyboardVerticalOffset={Platform.OS === "ios" ? 0 : 20}>
      <View style={S.header}>
        <TouchableOpacity onPress={() => setView("list")} style={{ marginRight: 14 }}>
          <Text style={{ color: "#fff", fontSize: 22, fontWeight: "700" }}>←</Text>
        </TouchableOpacity>
        <Text style={S.headerTitle}>New Message</Text>
      </View>
      <ScrollView contentContainerStyle={{ padding: 20, paddingBottom: 40 }} keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false}>
        <Text style={S.label}>Select Counselor</Text>
        <View style={{ gap: 10, marginBottom: 24 }}>
          {counselors.map(c => {
            const avatarUrl = buildPicUrl(c.profile_pic || c.avatar);
            const selected  = newRecvId === String(c.id);
            return (
              <TouchableOpacity key={c.id} style={[S.counselorOption, selected && S.counselorOptionActive]} onPress={() => setNewRecvId(String(c.id))} activeOpacity={0.8}>
                <View style={{ flexDirection: "row", alignItems: "center", gap: 12 }}>
                  {avatarUrl
                    ? <Image source={{ uri: avatarUrl }} style={S.composeAvatar} />
                    : <View style={[S.composeAvatarFallback, selected && { backgroundColor: "rgba(255,255,255,0.25)" }]}><Text style={{ color: "#fff", fontWeight: "800", fontSize: 14 }}>{getInitials(c.name)}</Text></View>
                  }
                  <View style={{ flex: 1 }}>
                    <Text style={[S.counselorOptionText, selected && { color: "#fff" }]}>{c.name}</Text>
                    {!!c.role && <Text style={{ fontSize: 11, color: selected ? "rgba(255,255,255,0.65)" : "#64748b" }}>{c.role}</Text>}
                  </View>
                  {selected && <Text style={{ color: "#fff", fontSize: 18 }}>✓</Text>}
                </View>
              </TouchableOpacity>
            );
          })}
          {counselors.length === 0 && <Text style={{ color: "#94a3b8", fontSize: 13 }}>No counselors available.</Text>}
        </View>
        <Text style={S.label}>Message</Text>
        <TextInput style={[S.input, { height: 140, textAlignVertical: "top" }]} placeholder="Write your message…" placeholderTextColor="#94a3b8" value={newBody} onChangeText={setNewBody} multiline />
        <TouchableOpacity style={[S.btn, (!newRecvId || !newBody.trim()) && { opacity: 0.5 }]} onPress={sendNew} disabled={sending || !newRecvId || !newBody.trim()} activeOpacity={0.85}>
          {sending ? <ActivityIndicator color="#fff"/> : <Text style={S.btnText}>Send Message  →</Text>}
        </TouchableOpacity>
      </ScrollView>
    </KeyboardAvoidingView>
  );

  // ══════════ VIEW: CHAT ══════════
  const thread      = conversations.find(c => c.id === activeConvo?.id)?.thread || activeConvo?.thread || [];
  const profData    = counselorProfiles[activeConvo?.id] || {};
  const convoAvatar = buildPicUrl(profData.profile_pic || profData.avatar || activeConvo?.avatar);

  return (
    <KeyboardAvoidingView style={{ flex: 1, backgroundColor: "#fff" }} behavior={Platform.OS === "ios" ? "padding" : "height"} keyboardVerticalOffset={Platform.OS === "ios" ? 90 : 0}>
      {/* Header */}
      <View style={S.chatHeader}>
        <TouchableOpacity onPress={() => { setView("list"); setActiveConvo(null); }} style={{ marginRight: 12 }}>
          <Text style={{ color: "#fff", fontSize: 22, fontWeight: "700" }}>←</Text>
        </TouchableOpacity>
        <TouchableOpacity onPress={() => openCounselorProfile(activeConvo)} activeOpacity={0.8} style={{ position: "relative", marginRight: 10 }}>
          {convoAvatar
            ? <Image source={{ uri: convoAvatar }} style={S.chatAvatarImg} />
            : <View style={S.chatAvatar}><Text style={S.chatAvatarText}>{activeConvo?.initials}</Text></View>
          }
          <View style={S.chatAvatarOnline} />
        </TouchableOpacity>
        <TouchableOpacity style={{ flex: 1 }} onPress={() => openCounselorProfile(activeConvo)} activeOpacity={0.8}>
          <Text style={S.chatName}>{activeConvo?.name}</Text>
          <Text style={S.chatSubtitle}>Tap to view profile</Text>
        </TouchableOpacity>
      </View>

      {/* Messages */}
      <FlatList
        ref={flatListRef}
        data={thread}
        keyExtractor={m => String(m.id)}
        contentContainerStyle={{ padding: 16, paddingBottom: 8 }}
        onContentSizeChange={() => flatListRef.current?.scrollToEnd({ animated: true })}
        onLayout={() => flatListRef.current?.scrollToEnd({ animated: false })}
        showsVerticalScrollIndicator={false}
        renderItem={({ item: msg, index }) => (
          <Bubble
            msg={msg}
            prevMsg={thread[index - 1] || null}
            initials={activeConvo?.initials}
            avatarUrl={convoAvatar}
            onLongPress={handleLongPress}
            onAvatarPress={() => openCounselorProfile(activeConvo)}
          />
        )}
        ListEmptyComponent={
          <View style={{ alignItems: "center", paddingTop: 60 }}>
            <Text style={{ fontSize: 40, marginBottom: 10 }}>👋</Text>
            <Text style={{ color: "#94a3b8", fontSize: 14 }}>Say hello to your counselor!</Text>
          </View>
        }
      />

      {/* Attach menu */}
      {showAttachMenu && (
        <View style={S.attachMenu}>
          {[
            { icon: "🖼️", label: "Gallery",  onPress: () => pickImage(false) },
            { icon: "📷", label: "Camera",   onPress: () => pickImage(true) },
            { icon: "🎬", label: "Video",    onPress: () => pickVideo(false) },
            { icon: "🎥", label: "Record",   onPress: () => pickVideo(true) },
            { icon: "📄", label: "File",     onPress: pickFile },
          ].map(item => (
            <TouchableOpacity key={item.label} style={S.attachMenuItem} onPress={item.onPress}>
              <View style={S.attachMenuCircle}><Text style={S.attachMenuIcon}>{item.icon}</Text></View>
              <Text style={S.attachMenuLabel}>{item.label}</Text>
            </TouchableOpacity>
          ))}
        </View>
      )}

      {/* Input bar */}
      <View style={S.inputBar}>
        <TouchableOpacity style={[S.attachBtn, showAttachMenu && { backgroundColor: "#1e3a5f" }]} onPress={() => setShowAttachMenu(p => !p)} activeOpacity={0.8}>
          <Text style={{ fontSize: 20, color: showAttachMenu ? "#fff" : "#64748b" }}>{showAttachMenu ? "✕" : "+"}</Text>
        </TouchableOpacity>
        <TextInput
          style={S.chatInput}
          placeholder={`Message ${activeConvo?.name || ""}…`}
          placeholderTextColor="#94a3b8"
          value={text}
          onChangeText={v => { setText(v); if (showAttachMenu) setShowAttachMenu(false); }}
          multiline maxLength={2000}
        />
        <TouchableOpacity
          style={[S.voiceBtn, isRecording && S.voiceBtnActive]}
          onPressIn={startRecording}
          onPressOut={stopRecording}
          activeOpacity={0.8}
        >
          <Text style={{ fontSize: 16 }}>{isRecording ? "⏹" : "🎤"}</Text>
        </TouchableOpacity>
        <TouchableOpacity style={[S.sendBtn, (!text.trim() || sending) && S.sendBtnDisabled]} onPress={sendReply} disabled={!text.trim() || sending} activeOpacity={0.8}>
          {sending ? <ActivityIndicator color="#fff" size="small"/> : <Text style={{ color: "#fff", fontSize: 18 }}>➤</Text>}
        </TouchableOpacity>
      </View>

      <CounselorModal visible={showCounselorModal} counselor={activeCounselor} onClose={() => setShowCounselorModal(false)} />
      <EditModal visible={showEditModal} message={editMsg} onSave={handleEditSave} onClose={() => { setShowEditModal(false); setEditMsg(null); }} />
    </KeyboardAvoidingView>
  );
}

const S = StyleSheet.create({
  header:             { backgroundColor: "#1e3a5f", flexDirection: "row", alignItems: "center", paddingHorizontal: 16, paddingBottom: 14, paddingTop: Platform.OS === "android" ? (StatusBar.currentHeight || 24) + 12 : 54 },
  headerTitle:        { fontSize: 18, fontWeight: "800", color: "#fff", flex: 1 },
  composeBtn:         { width: 38, height: 38, borderRadius: 19, backgroundColor: "#2563eb", alignItems: "center", justifyContent: "center" },

  convoRow:           { flexDirection: "row", alignItems: "center", padding: 14, borderBottomWidth: 1, borderBottomColor: "#f0f4f8", backgroundColor: "#fff", gap: 12 },
  convoRowUnread:     { backgroundColor: "#eff6ff" },
  convoAvatarWrap:    { position: "relative" },
  convoAvatar:        { width: 52, height: 52, borderRadius: 26, backgroundColor: "#1e3a5f", alignItems: "center", justifyContent: "center" },
  convoAvatarImg:     { width: 52, height: 52, borderRadius: 26 },
  convoAvatarText:    { color: "#fff", fontWeight: "800", fontSize: 16 },
  unreadBadge:        { position: "absolute", top: -2, right: -2, width: 18, height: 18, borderRadius: 9, backgroundColor: "#2563eb", alignItems: "center", justifyContent: "center", borderWidth: 2, borderColor: "#fff" },
  unreadBadgeText:    { color: "#fff", fontSize: 9, fontWeight: "800" },
  convoName:          { fontSize: 14, fontWeight: "600", color: "#1e293b" },
  convoTime:          { fontSize: 11, color: "#94a3b8" },
  convoPreview:       { fontSize: 13, color: "#94a3b8" },
  convoPreviewUnread: { color: "#1e3a5f", fontWeight: "600" },

  empty:              { flex: 1, alignItems: "center", justifyContent: "center", padding: 40 },
  emptyTitle:         { fontSize: 18, fontWeight: "700", color: "#1e3a5f", marginBottom: 6 },
  emptySub:           { fontSize: 13, color: "#94a3b8", marginBottom: 20, textAlign: "center" },
  emptyBtn:           { backgroundColor: "#1e3a5f", borderRadius: 10, paddingHorizontal: 24, paddingVertical: 12 },
  emptyBtnText:       { color: "#fff", fontWeight: "700" },

  label:                 { fontSize: 11, fontWeight: "700", color: "#475569", textTransform: "uppercase", letterSpacing: 0.5, marginBottom: 8 },
  input:                 { borderWidth: 1.5, borderColor: "#e2e8f0", borderRadius: 10, padding: 12, fontSize: 14, color: "#1e293b", backgroundColor: "#f8fafc", marginBottom: 14 },
  counselorOption:       { borderWidth: 1.5, borderColor: "#e2e8f0", borderRadius: 14, padding: 14, backgroundColor: "#f8fafc" },
  counselorOptionActive: { backgroundColor: "#1e3a5f", borderColor: "#1e3a5f" },
  counselorOptionText:   { fontSize: 14, color: "#1e293b", fontWeight: "700" },
  composeAvatar:         { width: 44, height: 44, borderRadius: 22 },
  composeAvatarFallback: { width: 44, height: 44, borderRadius: 22, backgroundColor: "#2563eb", alignItems: "center", justifyContent: "center" },
  btn:                   { backgroundColor: "#1e3a5f", borderRadius: 12, paddingVertical: 14, alignItems: "center" },
  btnText:               { color: "#fff", fontWeight: "700", fontSize: 15 },

  chatHeader:       { backgroundColor: "#1e3a5f", flexDirection: "row", alignItems: "center", paddingHorizontal: 16, paddingBottom: 14, paddingTop: Platform.OS === "android" ? (StatusBar.currentHeight || 24) + 12 : 54 },
  chatAvatar:       { width: 42, height: 42, borderRadius: 21, backgroundColor: "#2563eb", alignItems: "center", justifyContent: "center" },
  chatAvatarImg:    { width: 42, height: 42, borderRadius: 21, borderWidth: 2, borderColor: "rgba(255,255,255,0.3)" },
  chatAvatarText:   { color: "#fff", fontWeight: "800", fontSize: 14 },
  chatAvatarOnline: { position: "absolute", bottom: 0, right: 0, width: 12, height: 12, backgroundColor: "#22c55e", borderRadius: 6, borderWidth: 2, borderColor: "#1e3a5f" },
  chatName:         { fontSize: 15, fontWeight: "700", color: "#fff" },
  chatSubtitle:     { fontSize: 10, color: "rgba(255,255,255,0.5)" },

  bubbleRow:        { flexDirection: "row", alignItems: "flex-end", marginBottom: 4, gap: 8 },
  bubbleRowMine:    { flexDirection: "row-reverse" },
  miniAvatar:       { width: 28, height: 28, borderRadius: 14, backgroundColor: "#1e3a5f", alignItems: "center", justifyContent: "center" },
  miniAvatarImg:    { width: 28, height: 28, borderRadius: 14 },
  miniAvatarText:   { color: "#fff", fontSize: 9, fontWeight: "800" },
  bubble:           { padding: 11, borderRadius: 18 },
  bubbleMine:       { backgroundColor: "#1e3a5f", borderBottomRightRadius: 4 },
  bubbleOther:      { backgroundColor: "#f1f5f9", borderBottomLeftRadius: 4 },
  bubbleText:       { fontSize: 14, color: "#1e293b", lineHeight: 20 },
  msgTime:          { fontSize: 10, color: "#94a3b8", marginTop: 3 },

  attachImage:      { width: 220, height: 170, borderRadius: 12, marginBottom: 2 },

  videoThumb:       { width: 220, height: 140, borderRadius: 12, overflow: "hidden", backgroundColor: "#0f172a" },
  videoPlayOverlay: { position: "absolute", top: 0, left: 0, right: 0, bottom: 0, alignItems: "center", justifyContent: "center", backgroundColor: "rgba(0,0,0,0.3)" },
  videoPlayBtn:     { width: 52, height: 52, borderRadius: 26, backgroundColor: "rgba(255,255,255,0.92)", alignItems: "center", justifyContent: "center", shadowColor: "#000", shadowOffset: { width: 0, height: 2 }, shadowOpacity: 0.4, shadowRadius: 6, elevation: 6 },
  videoModal:       { flex: 1, backgroundColor: "#000", justifyContent: "center", alignItems: "center" },
  videoModalClose:  { marginTop: 24, backgroundColor: "rgba(255,255,255,0.15)", borderRadius: 30, paddingHorizontal: 32, paddingVertical: 12 },

  attachFile:       { flexDirection: "row", alignItems: "center", gap: 10, paddingVertical: 4 },

  voicePlayer:      { flexDirection: "row", alignItems: "center", gap: 10, minWidth: 180, paddingVertical: 4 },
  voicePlayerMine:  {},
  voicePlayBtn:     { width: 36, height: 36, borderRadius: 18, backgroundColor: "rgba(255,255,255,0.2)", alignItems: "center", justifyContent: "center" },
  voiceBar:         { height: 4, backgroundColor: "rgba(255,255,255,0.3)", borderRadius: 2, marginBottom: 3, overflow: "hidden" },
  voiceBarFill:     { height: "100%", borderRadius: 2 },
  voiceTime:        { fontSize: 10, color: "rgba(255,255,255,0.7)" },

  dateSep:          { flexDirection: "row", alignItems: "center", marginVertical: 12, gap: 8 },
  dateSepLine:      { flex: 1, height: 1, backgroundColor: "#e2e8f0" },
  dateSepText:      { fontSize: 11, color: "#94a3b8", fontWeight: "600" },

  inputBar:         { flexDirection: "row", alignItems: "flex-end", padding: 10, borderTopWidth: 1, borderTopColor: "#e2e8f0", backgroundColor: "#fff", gap: 6 },
  attachBtn:        { width: 40, height: 40, borderRadius: 20, backgroundColor: "#f1f5f9", alignItems: "center", justifyContent: "center" },
  chatInput:        { flex: 1, borderWidth: 1.5, borderColor: "#e2e8f0", borderRadius: 22, paddingHorizontal: 14, paddingVertical: 10, fontSize: 14, color: "#1e293b", maxHeight: 100, backgroundColor: "#f8fafc" },
  voiceBtn:         { width: 40, height: 40, borderRadius: 20, backgroundColor: "#f1f5f9", alignItems: "center", justifyContent: "center" },
  voiceBtnActive:   { backgroundColor: "#fef2f2", borderWidth: 2, borderColor: "#ef4444" },
  sendBtn:          { width: 42, height: 42, borderRadius: 21, backgroundColor: "#1e3a5f", alignItems: "center", justifyContent: "center" },
  sendBtnDisabled:  { backgroundColor: "#e2e8f0" },

  attachMenu:       { backgroundColor: "#fff", borderTopWidth: 1, borderTopColor: "#f0f4f8", paddingHorizontal: 16, paddingVertical: 14, flexDirection: "row", justifyContent: "space-around" },
  attachMenuItem:   { alignItems: "center", gap: 6 },
  attachMenuCircle: { width: 54, height: 54, borderRadius: 27, backgroundColor: "#f1f5f9", alignItems: "center", justifyContent: "center" },
  attachMenuIcon:   { fontSize: 26 },
  attachMenuLabel:  { fontSize: 10, color: "#475569", fontWeight: "600" },

  modalOverlay:                 { flex: 1, backgroundColor: "rgba(0,0,0,0.5)", justifyContent: "flex-end" },
  counselorModal:               { backgroundColor: "#fff", borderTopLeftRadius: 28, borderTopRightRadius: 28, paddingBottom: 44, paddingHorizontal: 24, paddingTop: 12, alignItems: "center" },
  counselorModalDragBar:        { width: 40, height: 4, borderRadius: 2, backgroundColor: "#e2e8f0", marginBottom: 20 },
  counselorModalHero:           { position: "relative", marginBottom: 14 },
  counselorModalAvatar:         { width: 96, height: 96, borderRadius: 48, borderWidth: 3, borderColor: "#e2e8f0" },
  counselorModalAvatarFallback: { width: 96, height: 96, borderRadius: 48, backgroundColor: "#1e3a5f", alignItems: "center", justifyContent: "center" },
  counselorModalInitials:       { color: "#fff", fontWeight: "800", fontSize: 32 },
  counselorOnlineBadge:         { position: "absolute", bottom: 4, right: 4, width: 24, height: 24, borderRadius: 12, backgroundColor: "#22c55e", borderWidth: 3, borderColor: "#fff" },
  counselorModalName:           { fontSize: 21, fontWeight: "800", color: "#1e3a5f", marginBottom: 4 },
  counselorModalRole:           { fontSize: 13, color: "#64748b", marginBottom: 18 },
  counselorModalDivider:        { width: "100%", height: 1, backgroundColor: "#f0f4f8", marginBottom: 18 },
  counselorModalInfo:           { width: "100%", gap: 12, marginBottom: 20 },
  counselorModalRow:            { flexDirection: "row", alignItems: "flex-start", gap: 10 },
  counselorModalIcon:           { fontSize: 15, width: 22 },
  counselorModalText:           { fontSize: 13, color: "#1e293b", flex: 1, lineHeight: 20 },
  counselorAvailChip:           { backgroundColor: "#dcfce7", borderRadius: 20, paddingHorizontal: 18, paddingVertical: 7, marginBottom: 22 },
  counselorAvailText:           { fontSize: 12, fontWeight: "700", color: "#16a34a" },
  counselorModalClose:          { backgroundColor: "#f1f5f9", borderRadius: 12, paddingHorizontal: 40, paddingVertical: 13 },
  counselorModalCloseText:      { fontWeight: "700", color: "#1e3a5f", fontSize: 14 },

  editOverlay:      { flex: 1, backgroundColor: "rgba(0,0,0,0.45)", justifyContent: "center", padding: 24 },
  editModal:        { backgroundColor: "#fff", borderRadius: 18, padding: 22 },
  editModalTitle:   { fontSize: 16, fontWeight: "800", color: "#1e3a5f", marginBottom: 14 },
  editInput:        { borderWidth: 1.5, borderColor: "#e2e8f0", borderRadius: 10, padding: 12, fontSize: 14, color: "#1e293b", minHeight: 80, textAlignVertical: "top", marginBottom: 16 },
  editModalActions: { flexDirection: "row", gap: 10 },
  editCancelBtn:    { flex: 1, backgroundColor: "#f1f5f9", borderRadius: 10, paddingVertical: 12, alignItems: "center" },
  editCancelText:   { fontWeight: "700", color: "#64748b" },
  editSaveBtn:      { flex: 1, backgroundColor: "#1e3a5f", borderRadius: 10, paddingVertical: 12, alignItems: "center" },
  editSaveText:     { fontWeight: "700", color: "#fff" },
});