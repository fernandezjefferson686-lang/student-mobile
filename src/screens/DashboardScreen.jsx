import { useState, useEffect, useRef } from "react";
import {
  View, Text, ScrollView, TouchableOpacity, StyleSheet,
  RefreshControl, Image, Platform, Modal, StatusBar, Animated,
} from "react-native";
import Svg, { Path } from "react-native-svg";
import api from "../services/api";
import { getUser, clearAll } from "../storage/auth";

const fmtDate = raw => {
  if (!raw) return "—";
  const d = new Date(raw);
  return isNaN(d) ? raw : d.toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });
};
const fmtTime = raw => {
  if (!raw) return "";
  if (/AM|PM/i.test(raw)) return raw;
  const [h, m] = raw.split(":");
  return `${+h % 12 || 12}:${m} ${+h >= 12 ? "PM" : "AM"}`;
};
const buildPicUrl = picPath => {
  if (!picPath) return null;
  if (picPath.startsWith("http")) return picPath;
  const cleanPath = picPath.replace(/^\/+/, "").replace(/^storage\//, "");
  const base = Platform.OS === "web"
    ? "http://localhost:8000/storage"
    : "http://10.44.227.240:8000/storage";
  return `${base}/${cleanPath}?t=${Date.now()}`;
};
const daysUntil = raw => {
  if (!raw) return null;
  const d = new Date(raw); const now = new Date();
  now.setHours(0,0,0,0); d.setHours(0,0,0,0);
  return Math.round((d - now) / 86400000);
};

const DEFAULT_COUNSELOR = {
  name: "Guidance Counselor", role: "Guidance Counselor",
  department: "Guidance Office", office: "Room 201, Main Building",
  schedule: "Mon–Fri, 8AM–5PM", email: "", phone: "", bio: "", avatar: null,
};

function WaveHand() {
  const anim = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    Animated.loop(
      Animated.sequence([
        Animated.timing(anim, { toValue: 1, duration: 350, useNativeDriver: true }),
        Animated.timing(anim, { toValue: 0, duration: 350, useNativeDriver: true }),
        Animated.timing(anim, { toValue: 1, duration: 350, useNativeDriver: true }),
        Animated.timing(anim, { toValue: 0, duration: 350, useNativeDriver: true }),
        Animated.delay(2800),
      ])
    ).start();
  }, []);
  const rotate = anim.interpolate({ inputRange: [0, 1], outputRange: ["0deg", "22deg"] });
  return (
    <Animated.Text style={{ fontSize: 20, transform: [{ rotate }] }}>👋</Animated.Text>
  );
}

export default function DashboardScreen({ navigation }) {
  const [user,             setUser]             = useState(null);
  const [requests,         setRequests]         = useState([]);
  const [caseNotes,        setCaseNotes]        = useState([]);
  const [profile,          setProfile]          = useState(null);
  const [loading,          setLoading]          = useState(true);
  const [refreshing,       setRefreshing]       = useState(false);
  const [counselor,        setCounselor]        = useState(DEFAULT_COUNSELOR);
  const [counselorLoading, setCounselorLoading] = useState(true);
  const [avatarError,      setAvatarError]      = useState(false);
  const [showCounselorPic, setShowCounselorPic] = useState(false);

  const greeting = () => {
    const h = new Date().getHours();
    if (h < 12) return "Good morning";
    if (h < 17) return "Good afternoon";
    return "Good evening";
  };

  const loadCounselor = async () => {
    try {
      const res = await api.get("/counselor/profile");
      const p   = res.data?.counselor || res.data;
      if (p) {
        setCounselor({
          name:       p.name       || DEFAULT_COUNSELOR.name,
          role:       p.role       || DEFAULT_COUNSELOR.role,
          department: p.department || DEFAULT_COUNSELOR.department,
          office:     p.office     || DEFAULT_COUNSELOR.office,
          schedule:   p.schedule   || DEFAULT_COUNSELOR.schedule,
          email:      p.email      || "",
          phone:      p.phone      || "",
          bio:        p.bio        || "",
          avatar:     p.profile_pic || p.avatar || null,
        });
        setAvatarError(false);
      }
    } catch (e) { console.log("Counselor load error:", e.message); }
    finally { setCounselorLoading(false); }
  };

  const loadData = async () => {
    try {
      const u = await getUser();
      setUser(u);
      const [reqRes, noteRes, profRes] = await Promise.all([
        api.get("/user/counseling-requests"),
        api.get("/user/case-notes"),
        api.get("/user/profile"),
      ]);
      setRequests(reqRes.data?.requests || reqRes.data || []);
      setCaseNotes(noteRes.data?.notes  || []);
      setProfile(profRes.data?.profile  || null);
    } catch (e) { console.log("Dashboard load error:", e.message); }
    finally { setLoading(false); setRefreshing(false); }
  };

  useEffect(() => { loadData(); loadCounselor(); }, []);

  const fullName   = profile?.full_name || user?.name || "Student";
  const profilePic = buildPicUrl(profile?.profile_pic);
  const initials   = fullName.split(" ").filter(Boolean).map(p => p[0]).join("").toUpperCase().slice(0, 2);

  const counselorInitials  = (counselor.name || "GC").split(" ").filter(Boolean).map(w => w[0]).join("").toUpperCase().slice(0, 2);
  const counselorAvatarUrl = !avatarError ? buildPicUrl(counselor.avatar) : null;

  const dept      = profile?.department || null;
  const yearLevel = profile?.year_level  || null;
  const studentId = profile?.student_id  || null;

  const deptYearLabel = [
    dept,
    yearLevel ? `Year ${yearLevel}` : null,
  ].filter(Boolean).join(" · ") || null;

  const pending   = requests.filter(r => r.status === "Pending").length;
  const completed = requests.filter(r => {
    if (r.status !== "Approved") return false;
    const d = new Date(r.session_date || r.date);
    const te = new Date(); te.setHours(23,59,59,999);
    return !isNaN(d) && d <= te;
  }).length;

  const upcomingSessions = requests
    .filter(r => {
      if (r.status !== "Approved") return false;
      const d = new Date(r.session_date || r.date);
      return !isNaN(d) && d >= new Date(new Date().setHours(0,0,0,0));
    })
    .sort((a, b) => new Date(a.session_date || a.date) - new Date(b.session_date || b.date));

  const followUp   = caseNotes.find(n => n.follow_up_needed && n.fu_status !== "Completed");
  const recentReqs = [...requests].sort((a, b) => new Date(b.created_at) - new Date(a.created_at)).slice(0, 3);

  const statusStyle = s => {
    if (s === "Approved") return { bg: "#f0fdf4", color: "#16a34a" };
    if (s === "Pending")  return { bg: "#fff7ed", color: "#d97706" };
    if (s === "Rejected") return { bg: "#fef2f2", color: "#dc2626" };
    return { bg: "#f8fafc", color: "#64748b" };
  };

  const statsData = [
    { label: "Total",    value: requests.length,         accent: "#2563eb" },
    { label: "Pending",  value: pending,                 accent: pending > 0 ? "#d97706" : "#94a3b8" },
    { label: "Upcoming", value: upcomingSessions.length, accent: upcomingSessions.length > 0 ? "#059669" : "#94a3b8" },
    { label: "Done",     value: completed,               accent: "#16a34a" },
  ];

  const quickActions = [
    { label: "Book Session", icon: "📋", screen: "CounselingRequest", bg: "#eff6ff", color: "#1d4ed8" },
    { label: "My Records",   icon: "📁", screen: "Records",           bg: "#f0fdf4", color: "#15803d" },
    { label: "History",      icon: "🕐", screen: "History",           bg: "#fdf4ff", color: "#7e22ce" },
    { label: "Messages",     icon: "💬", screen: "Messages",          bg: "#ecfdf5", color: "#065f46" },
  ];

  const handleLogout = async () => { await clearAll(); navigation.replace("Login"); };

  return (
    <View style={S.root}>
      <StatusBar barStyle="light-content" backgroundColor="#0f2747" />

      {/* ══════════════════════════════════════════
          FIXED HERO — Warm & Welcoming
      ══════════════════════════════════════════ */}
      <View style={S.hero}>

        {/* Decorative radial glow blobs — no hard lines, just warmth */}
        <View style={S.heroGlowLeft} />
        <View style={S.heroGlowRight} />
        <View style={S.heroGlowBottom} />

        {/* ── Row 1: portal label + logout ── */}
        <View style={S.heroTopRow}>
          <View style={S.portalLabelRow}>
            <View style={S.onlinePulse} />
            <Text style={S.heroTag}>Student Portal</Text>
          </View>
          <TouchableOpacity style={S.logoutBtn} onPress={handleLogout} activeOpacity={0.8}>
            <Text style={S.logoutIcon}>🚪</Text>
            <Text style={S.logoutLabel}>Logout</Text>
          </TouchableOpacity>
        </View>

        {/* ── Row 2: avatar + name block ── */}
        <View style={S.heroProfileRow}>

          {/* Avatar with warm glow ring */}
          <View style={S.avatarWrap}>
            <View style={S.avatarGlowRing} />
            <View style={S.avatarRing}>
              {profilePic ? (
                <Image source={{ uri: profilePic }} style={S.avatarImg} />
              ) : (
                <View style={S.avatarFallback}>
                  <Text style={S.avatarInitials}>{initials}</Text>
                </View>
              )}
            </View>
            <View style={S.onlineDot} />
          </View>

          {/* Name block */}
          <View style={S.heroNameBlock}>

            {/* Greeting + wave */}
            <View style={S.greetingRow}>
              <Text style={S.greetingText}>{greeting()},</Text>
              <WaveHand />
            </View>

            {/* Full name — the star of the hero */}
            <Text style={S.heroFullName} numberOfLines={1} adjustsFontSizeToFit>
              {fullName}
            </Text>

            {/* Dept · Year  |  Student ID */}
            <View style={S.heroInfoRow}>
              {deptYearLabel && (
                <View style={S.heroDeptPill}>
                  <Text style={S.heroDeptPillText}>🎓 {deptYearLabel}</Text>
                </View>
              )}
              {studentId && (
                <>
                  {deptYearLabel && <View style={S.heroDivider} />}
                  <Text style={S.heroIdText}>{studentId}</Text>
                </>
              )}
            </View>

          </View>
        </View>

        {/* Soft wave transition to scroll area */}
        <View style={S.heroWaveBottom}>
          <Svg viewBox="0 0 400 20" width="100%" height={20} preserveAspectRatio="none">
            <Path
              d="M0,10 C60,20 140,0 220,10 C300,20 360,4 400,10 L400,20 L0,20 Z"
              fill="rgba(255,255,255,0.05)"
            />
            <Path
              d="M0,14 C80,6 180,20 280,12 C340,8 380,16 400,14 L400,20 L0,20 Z"
              fill="rgba(255,255,255,0.04)"
            />
          </Svg>
        </View>
      </View>

      {/* ══════════════════════════════════════════
          SCROLLABLE CONTENT
      ══════════════════════════════════════════ */}
      <ScrollView
        style={S.scroll}
        contentContainerStyle={{ paddingBottom: 40 }}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={() => { setRefreshing(true); loadData(); loadCounselor(); }}
          />
        }
        showsVerticalScrollIndicator={false}
      >

        {/* ── Stats row ── */}
        <View style={S.statsRow}>
          {statsData.map((s, i) => (
            <View key={i} style={[S.statCard, { borderTopColor: s.accent }]}>
              <Text style={[S.statVal, { color: s.accent }]}>{s.value}</Text>
              <Text style={S.statLabel}>{s.label}</Text>
            </View>
          ))}
        </View>

        {/* ── Upcoming Sessions ── */}
        <View style={S.upcomingSection}>
          <View style={S.upcomingHeader}>
            <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
              <Text style={S.upcomingHeading}>📅 Upcoming Sessions</Text>
              {upcomingSessions.length > 0 && (
                <View style={S.upcomingBadge}>
                  <Text style={S.upcomingBadgeText}>{upcomingSessions.length}</Text>
                </View>
              )}
            </View>
            <TouchableOpacity onPress={() => navigation.navigate("CounselingRequest")}>
              <Text style={S.seeAll}>View all →</Text>
            </TouchableOpacity>
          </View>

          {loading ? (
            <View style={S.centered}><Text style={S.loadingText}>Loading sessions…</Text></View>
          ) : upcomingSessions.length === 0 ? (
            <View style={S.upcomingEmpty}>
              <Text style={{ fontSize: 36, marginBottom: 10 }}>📆</Text>
              <Text style={S.upcomingEmptyTitle}>No Upcoming Sessions</Text>
              <Text style={S.upcomingEmptyDesc}>
                You have no approved sessions scheduled. Book one with your counselor.
              </Text>
              <TouchableOpacity style={S.bookBtn} onPress={() => navigation.navigate("CounselingRequest")} activeOpacity={0.85}>
                <Text style={S.bookBtnText}>📋 Book a Session</Text>
              </TouchableOpacity>
            </View>
          ) : (
            upcomingSessions.map((r, idx) => {
              const days       = daysUntil(r.session_date || r.date);
              const isToday    = days === 0;
              const isTomorrow = days === 1;
              const dayLabel   = isToday ? "TODAY" : isTomorrow ? "TOMORROW" : `IN ${days} DAY${days !== 1 ? "S" : ""}`;
              const cardBg     = isToday ? "#fff7ed" : idx === 0 ? "#eff6ff" : "#f8fafc";
              const accent     = isToday ? "#d97706" : "#2563eb";
              const border     = isToday ? "#fed7aa" : idx === 0 ? "#bfdbfe" : "#e2e8f0";
              return (
                <TouchableOpacity key={r.id}
                  style={[S.sessionCard, { backgroundColor: cardBg, borderColor: border }]}
                  onPress={() => navigation.navigate("CounselingRequest")} activeOpacity={0.85}>
                  <View style={[S.sessionBar, { backgroundColor: accent }]} />
                  <View style={{ flex: 1, paddingLeft: 14 }}>
                    <View style={S.sessionTopRow}>
                      <Text style={S.sessionType}>{r.session_type || r.type || "Counseling Session"}</Text>
                      <View style={[S.dayPill, { backgroundColor: accent }]}>
                        <Text style={S.dayPillText}>{dayLabel}</Text>
                      </View>
                    </View>
                    <View style={S.sessionMetaRow}>
                      <View style={S.sessionMetaItem}>
                        <Text style={S.metaIcon}>📅</Text>
                        <Text style={[S.metaText, { color: accent, fontWeight: "700" }]}>{fmtDate(r.session_date || r.date)}</Text>
                      </View>
                      {(r.session_time || r.time) && (
                        <View style={S.sessionMetaItem}>
                          <Text style={S.metaIcon}>🕐</Text>
                          <Text style={S.metaText}>{fmtTime(r.session_time || r.time)}</Text>
                        </View>
                      )}
                      {r.mode && (
                        <View style={S.sessionMetaItem}>
                          <Text style={S.metaIcon}>{r.mode === "Online" ? "💻" : "🏫"}</Text>
                          <Text style={S.metaText}>{r.mode}</Text>
                        </View>
                      )}
                    </View>
                    <View style={S.sessionCounselorRow}>
                      <View style={S.sessionCounselorDot}>
                        <Text style={{ color: "#fff", fontSize: 8, fontWeight: "800" }}>{counselorInitials}</Text>
                      </View>
                      <Text style={S.sessionCounselorText}>{counselor.name}</Text>
                    </View>
                  </View>
                  <Text style={[S.sessionArrow, { color: accent }]}>›</Text>
                </TouchableOpacity>
              );
            })
          )}
        </View>

        {/* ── Follow-up Alert ── */}
        {followUp && (
          <TouchableOpacity style={S.followUpAlert} onPress={() => navigation.navigate("Records")} activeOpacity={0.8}>
            <Text style={{ fontSize: 20 }}>🔄</Text>
            <View style={{ flex: 1, marginLeft: 10 }}>
              <Text style={S.followUpTitle}>Follow-up Session Scheduled</Text>
              <Text style={S.followUpDesc}>Check your Counseling Records for details.</Text>
            </View>
            <Text style={S.followUpArrow}>→</Text>
          </TouchableOpacity>
        )}

        {/* ── Quick Actions ── */}
        <View style={S.section}>
          <Text style={S.sectionTitle}>⚡ Quick Actions</Text>
          <View style={S.actionsGrid}>
            {quickActions.map(a => (
              <TouchableOpacity key={a.screen} style={[S.actionCard, { backgroundColor: a.bg }]}
                onPress={() => navigation.navigate(a.screen)} activeOpacity={0.8}>
                <Text style={S.actionIcon}>{a.icon}</Text>
                <Text style={[S.actionLabel, { color: a.color }]}>{a.label}</Text>
              </TouchableOpacity>
            ))}
          </View>
        </View>

        {/* ── Recent Requests ── */}
        <View style={S.section}>
          <View style={S.sectionHeader}>
            <Text style={S.sectionTitle}>📋 Recent Requests</Text>
            <TouchableOpacity onPress={() => navigation.navigate("CounselingRequest")}>
              <Text style={S.seeAll}>View all →</Text>
            </TouchableOpacity>
          </View>
          {loading ? (
            <Text style={S.loadingText}>Loading…</Text>
          ) : recentReqs.length === 0 ? (
            <View style={S.empty}>
              <Text style={S.emptyIcon}>📭</Text>
              <Text style={S.emptyText}>No requests yet.</Text>
              <TouchableOpacity style={S.emptyBtn} onPress={() => navigation.navigate("CounselingRequest")}>
                <Text style={S.emptyBtnText}>Book Your First Session</Text>
              </TouchableOpacity>
            </View>
          ) : (
            recentReqs.map(r => {
              const sc = statusStyle(r.status);
              return (
                <View key={r.id} style={S.reqItem}>
                  <View style={{ flex: 1 }}>
                    <Text style={S.reqType}>{r.session_type || r.type || "General"}</Text>
                    <Text style={S.reqMeta}>
                      📅 {fmtDate(r.session_date || r.date)}
                      {(r.session_time || r.time) ? `  🕐 ${fmtTime(r.session_time || r.time)}` : ""}
                    </Text>
                  </View>
                  <View style={[S.statusPill, { backgroundColor: sc.bg }]}>
                    <Text style={[S.statusText, { color: sc.color }]}>{r.status}</Text>
                  </View>
                </View>
              );
            })
          )}
        </View>

        {/* ── Your Counselor ── */}
        <View style={S.section}>
          <Text style={S.sectionTitle}>🩺 Your Counselor</Text>
          <View style={S.counselorCard}>
            <TouchableOpacity
              onPress={() => counselorAvatarUrl && setShowCounselorPic(true)}
              activeOpacity={counselorAvatarUrl ? 0.75 : 1}
              style={S.counselorAvatarWrap}
            >
              {counselorAvatarUrl ? (
                <>
                  <Image source={{ uri: counselorAvatarUrl }} style={S.counselorAvatarImg} onError={() => setAvatarError(true)} />
                  <View style={S.counselorZoomBadge}><Text style={{ color: "#fff", fontSize: 7 }}>🔍</Text></View>
                </>
              ) : (
                <View style={S.counselorAvatarCircle}>
                  <Text style={S.counselorAvatarText}>{counselorInitials}</Text>
                </View>
              )}
              <View style={S.counselorOnlineDot} />
            </TouchableOpacity>
            <View style={{ flex: 1, marginLeft: 14 }}>
              <Text style={S.counselorName}>{counselorLoading ? "Loading…" : counselor.name}</Text>
              <Text style={S.counselorRole}>{counselor.role}</Text>
              <Text style={S.counselorInfo}>📍 {counselor.office}</Text>
              <Text style={S.counselorInfo}>🕐 {counselor.schedule}</Text>
              {!!counselor.email && <Text style={S.counselorInfo}>✉️ {counselor.email}</Text>}
              {!!counselor.bio && <Text style={S.counselorBio} numberOfLines={2}>{counselor.bio}</Text>}
              <View style={S.counselorAvailChip}>
                <Text style={S.counselorAvailText}>● Available for sessions</Text>
              </View>
            </View>
          </View>
          <TouchableOpacity style={S.btn} onPress={() => navigation.navigate("CounselingRequest")}>
            <Text style={S.btnText}>📋 Request Session</Text>
          </TouchableOpacity>
        </View>

      </ScrollView>

      {/* ── Counselor Pic Modal ── */}
      <Modal visible={showCounselorPic} transparent animationType="fade" onRequestClose={() => setShowCounselorPic(false)}>
        <TouchableOpacity style={S.picModalOverlay} activeOpacity={1} onPress={() => setShowCounselorPic(false)}>
          <View style={S.picModalContent}>
            <Text style={S.picModalName}>{counselor.name}</Text>
            <Text style={S.picModalRole}>{counselor.role}</Text>
            <Image source={{ uri: counselorAvatarUrl }} style={S.picModalImage} resizeMode="contain" />
            <TouchableOpacity style={S.picModalClose} onPress={() => setShowCounselorPic(false)} activeOpacity={0.8}>
              <Text style={S.picModalCloseText}>✕  Close</Text>
            </TouchableOpacity>
          </View>
        </TouchableOpacity>
      </Modal>
    </View>
  );
}

// ─── Color tokens ────────────────────────────────────────────
const HERO = "#162f50";

const S = StyleSheet.create({
  root:  { flex: 1, backgroundColor: "#f8fafc" },
  scroll:{ flex: 1 },

  // ═══════════════════════════════════════════
  //  HERO — Warm, welcoming, no hard lines
  // ═══════════════════════════════════════════
  hero: {
    backgroundColor: HERO,
    paddingTop:        Platform.OS === "android" ? (StatusBar.currentHeight || 28) + 14 : 58,
    paddingHorizontal: 20,
    paddingBottom:     0,
    overflow:          "hidden",         // clips glow blobs cleanly
    shadowColor:       "#000",
    shadowOpacity:     0.30,
    shadowOffset:      { width: 0, height: 6 },
    shadowRadius:      18,
    elevation:         10,
  },

  // Soft radial glow blobs — replace the hard accent bar
  heroGlowLeft: {
    position:        "absolute",
    top:             -50,
    left:            -70,
    width:           240,
    height:          240,
    borderRadius:    120,
    backgroundColor: "rgba(56, 119, 235, 0.22)",
  },
  heroGlowRight: {
    position:        "absolute",
    top:             -20,
    right:           -90,
    width:           220,
    height:          220,
    borderRadius:    110,
    backgroundColor: "rgba(99, 179, 255, 0.11)",
  },
  heroGlowBottom: {
    position:        "absolute",
    bottom:          -30,
    left:            "30%",
    width:           180,
    height:          180,
    borderRadius:    90,
    backgroundColor: "rgba(37, 99, 235, 0.10)",
  },

  // Row 1: portal label + logout
  heroTopRow: {
    flexDirection:  "row",
    alignItems:     "center",
    justifyContent: "space-between",
    marginBottom:   18,
  },
  portalLabelRow: {
    flexDirection: "row",
    alignItems:    "center",
    gap:           7,
  },
  onlinePulse: {
    width:           8,
    height:          8,
    borderRadius:    4,
    backgroundColor: "#22c55e",
  },
  heroTag: {
    fontSize:      10,
    color:         "rgba(255,255,255,0.45)",
    textTransform: "uppercase",
    letterSpacing: 1.5,
    fontWeight:    "700",
  },
  logoutBtn: {
    flexDirection:     "row",
    alignItems:        "center",
    gap:               5,
    backgroundColor:   "rgba(255,255,255,0.09)",
    borderWidth:       1,
    borderColor:       "rgba(255,255,255,0.16)",
    borderRadius:      22,
    paddingHorizontal: 13,
    paddingVertical:   7,
  },
  logoutIcon:  { fontSize: 14 },
  logoutLabel: { fontSize: 11, color: "rgba(255,255,255,0.7)", fontWeight: "600" },

  // Row 2: avatar + name block
  heroProfileRow: {
    flexDirection: "row",
    alignItems:    "center",
    gap:           16,
    marginBottom:  18,
  },

  // Avatar — outer glow ring + inner ring
  avatarWrap:    { position: "relative", flexShrink: 0 },
  avatarGlowRing: {
    position:        "absolute",
    top:             -5,
    left:            -5,
    width:           76,
    height:          76,
    borderRadius:    38,
    backgroundColor: "rgba(96, 165, 250, 0.20)",
  },
  avatarRing: {
    width:           66,
    height:          66,
    borderRadius:    33,
    borderWidth:     2.5,
    borderColor:     "rgba(147, 197, 253, 0.50)",
    overflow:        "hidden",
    alignItems:      "center",
    justifyContent:  "center",
    backgroundColor: "#2563eb",
  },
  avatarImg:      { width: 66, height: 66, borderRadius: 33 },
  avatarFallback: {
    width: 66, height: 66, borderRadius: 33,
    backgroundColor: "#2563eb",
    alignItems: "center", justifyContent: "center",
  },
  avatarInitials: { color: "#fff", fontWeight: "800", fontSize: 22 },
  onlineDot: {
    position:        "absolute",
    bottom:          2,
    right:           2,
    width:           15,
    height:          15,
    backgroundColor: "#22c55e",
    borderRadius:    8,
    borderWidth:     2.5,
    borderColor:     HERO,
  },

  // Name block
  heroNameBlock: { flex: 1 },

  greetingRow: {
    flexDirection: "row",
    alignItems:    "center",
    gap:           6,
    marginBottom:  4,
  },
  greetingText: {
    fontSize:      14,
    color:         "rgba(255,255,255,0.65)",
    fontWeight:    "600",
    letterSpacing: 0.2,
  },

  // Student name — large, confident, celebrated
  heroFullName: {
    fontSize:          26,
    fontWeight:        "900",
    color:             "#ffffff",
    marginBottom:      8,
    letterSpacing:     -0.5,
    textShadowColor:   "rgba(37, 99, 235, 0.5)",
    textShadowOffset:  { width: 0, height: 2 },
    textShadowRadius:  10,
  },

  // Single info row: dept pill + divider + student ID
  heroInfoRow: {
    flexDirection: "row",
    alignItems:    "center",
    gap:           8,
    flexWrap:      "wrap",
  },
  heroDeptPill: {
    backgroundColor:   "rgba(96, 165, 250, 0.18)",
    borderWidth:       1,
    borderColor:       "rgba(96, 165, 250, 0.32)",
    borderRadius:      20,
    paddingHorizontal: 10,
    paddingVertical:   4,
  },
  heroDeptPillText: {
    fontSize:   11,
    color:      "#bfdbfe",
    fontWeight: "700",
  },
  heroDivider: {
    width:           1,
    height:          12,
    backgroundColor: "rgba(255,255,255,0.18)",
  },
  heroIdText: {
    fontSize:   11,
    color:      "rgba(255,255,255,0.35)",
    fontWeight: "500",
  },

  // Layered bottom wave — softer transition
  heroWaveBottom: { marginHorizontal: -20 },

  // ═══════════════════════════════════════════
  //  STATS
  // ═══════════════════════════════════════════
  statsRow: {
    flexDirection:  "row",
    paddingHorizontal: 14,
    paddingTop:     14,
    paddingBottom:  4,
    gap:            10,
  },
  statCard: {
    flex:            1,
    backgroundColor: "#fff",
    borderRadius:    12,
    padding:         12,
    alignItems:      "center",
    borderTopWidth:  3,
    shadowColor:     "#000",
    shadowOpacity:   0.05,
    shadowRadius:    4,
    elevation:       2,
  },
  statVal:   { fontSize: 22, fontWeight: "800" },
  statLabel: { fontSize: 10, color: "#64748b", marginTop: 2, textAlign: "center" },

  // ═══════════════════════════════════════════
  //  UPCOMING
  // ═══════════════════════════════════════════
  upcomingSection:    { margin: 14, marginTop: 10, backgroundColor: "#fff", borderRadius: 16, padding: 16, shadowColor: "#000", shadowOpacity: 0.05, shadowRadius: 8, elevation: 3 },
  upcomingHeader:     { flexDirection: "row", justifyContent: "space-between", alignItems: "center", marginBottom: 14 },
  upcomingHeading:    { fontSize: 15, fontWeight: "800", color: "#1e3a5f" },
  upcomingBadge:      { backgroundColor: "#2563eb", borderRadius: 12, paddingHorizontal: 8, paddingVertical: 2, minWidth: 22, alignItems: "center" },
  upcomingBadgeText:  { color: "#fff", fontSize: 11, fontWeight: "800" },
  seeAll:             { fontSize: 12, color: "#2563eb", fontWeight: "600" },
  upcomingEmpty:      { alignItems: "center", paddingVertical: 24 },
  upcomingEmptyTitle: { fontSize: 15, fontWeight: "700", color: "#1e3a5f", marginBottom: 6 },
  upcomingEmptyDesc:  { fontSize: 12, color: "#94a3b8", textAlign: "center", marginBottom: 16, lineHeight: 18 },
  centered:           { alignItems: "center", paddingVertical: 20 },
  bookBtn:            { backgroundColor: "#1e3a5f", borderRadius: 10, paddingHorizontal: 24, paddingVertical: 11 },
  bookBtnText:        { color: "#fff", fontWeight: "700", fontSize: 14 },

  sessionCard:          { flexDirection: "row", alignItems: "center", borderRadius: 14, borderWidth: 1.5, marginBottom: 10, overflow: "hidden", paddingVertical: 14, paddingRight: 14 },
  sessionBar:           { width: 5, alignSelf: "stretch", borderRadius: 4, marginLeft: 2 },
  sessionTopRow:        { flexDirection: "row", justifyContent: "space-between", alignItems: "center", marginBottom: 8 },
  sessionType:          { fontSize: 14, fontWeight: "800", color: "#1e293b", flex: 1, marginRight: 8 },
  dayPill:              { borderRadius: 20, paddingHorizontal: 9, paddingVertical: 3 },
  dayPillText:          { color: "#fff", fontSize: 10, fontWeight: "800", letterSpacing: 0.5 },
  sessionMetaRow:       { flexDirection: "row", flexWrap: "wrap", gap: 10, marginBottom: 8 },
  sessionMetaItem:      { flexDirection: "row", alignItems: "center", gap: 4 },
  metaIcon:             { fontSize: 13 },
  metaText:             { fontSize: 12, color: "#475569", fontWeight: "500" },
  sessionCounselorRow:  { flexDirection: "row", alignItems: "center", gap: 6 },
  sessionCounselorDot:  { width: 20, height: 20, borderRadius: 10, backgroundColor: "#1e3a5f", alignItems: "center", justifyContent: "center" },
  sessionCounselorText: { fontSize: 11, color: "#64748b", fontWeight: "600" },
  sessionArrow:         { fontSize: 28, fontWeight: "300", marginLeft: 4 },

  followUpAlert: { marginHorizontal: 14, marginBottom: 12, backgroundColor: "#fffbeb", borderRadius: 12, padding: 14, flexDirection: "row", alignItems: "center", borderLeftWidth: 4, borderLeftColor: "#f59e0b", borderWidth: 1, borderColor: "#fde68a" },
  followUpTitle: { fontWeight: "700", fontSize: 13, color: "#92400e" },
  followUpDesc:  { fontSize: 11, color: "#b45309", marginTop: 2 },
  followUpArrow: { color: "#d97706", fontWeight: "700", fontSize: 16, marginLeft: 8 },

  section:       { marginHorizontal: 14, marginBottom: 14, backgroundColor: "#fff", borderRadius: 14, padding: 16, shadowColor: "#000", shadowOpacity: 0.04, shadowRadius: 8, elevation: 2 },
  sectionHeader: { flexDirection: "row", justifyContent: "space-between", alignItems: "center", marginBottom: 12 },
  sectionTitle:  { fontSize: 14, fontWeight: "700", color: "#1e3a5f", marginBottom: 12 },
  actionsGrid:   { flexDirection: "row", flexWrap: "wrap", gap: 10 },
  actionCard:    { width: "47%", borderRadius: 12, padding: 14, alignItems: "center" },
  actionIcon:    { fontSize: 24, marginBottom: 6 },
  actionLabel:   { fontSize: 12, fontWeight: "700", textAlign: "center" },

  reqItem:    { flexDirection: "row", alignItems: "center", paddingVertical: 10, borderBottomWidth: 1, borderBottomColor: "#f0f4f8" },
  reqType:    { fontWeight: "700", fontSize: 13, color: "#1e293b" },
  reqMeta:    { fontSize: 11, color: "#64748b", marginTop: 2 },
  statusPill: { borderRadius: 20, paddingHorizontal: 10, paddingVertical: 4 },
  statusText: { fontSize: 11, fontWeight: "700" },

  counselorCard:         { flexDirection: "row", alignItems: "flex-start", marginBottom: 14 },
  counselorAvatarWrap:   { position: "relative", width: 52, height: 52, flexShrink: 0 },
  counselorAvatarImg:    { width: 52, height: 52, borderRadius: 26 },
  counselorAvatarCircle: { width: 52, height: 52, borderRadius: 26, backgroundColor: "#1e3a5f", alignItems: "center", justifyContent: "center" },
  counselorAvatarText:   { color: "#fff", fontWeight: "800", fontSize: 16 },
  counselorZoomBadge:    { position: "absolute", bottom: 0, right: 0, width: 17, height: 17, borderRadius: 9, backgroundColor: "rgba(0,0,0,0.55)", alignItems: "center", justifyContent: "center", borderWidth: 1.5, borderColor: "#fff" },
  counselorOnlineDot:    { position: "absolute", top: 0, right: 0, width: 13, height: 13, backgroundColor: "#22c55e", borderRadius: 7, borderWidth: 2, borderColor: "#fff" },
  counselorName:         { fontWeight: "800", fontSize: 14, color: "#1e3a5f", marginBottom: 1 },
  counselorRole:         { fontSize: 11, color: "#64748b", marginBottom: 5 },
  counselorInfo:         { fontSize: 11, color: "#475569", marginBottom: 2 },
  counselorBio:          { fontSize: 11, color: "#94a3b8", fontStyle: "italic", marginTop: 4, lineHeight: 15 },
  counselorAvailChip:    { alignSelf: "flex-start", backgroundColor: "#dcfce7", borderRadius: 20, paddingHorizontal: 10, paddingVertical: 3, marginTop: 6 },
  counselorAvailText:    { fontSize: 10, fontWeight: "700", color: "#16a34a" },

  picModalOverlay:   { flex: 1, backgroundColor: "rgba(0,0,0,0.88)", alignItems: "center", justifyContent: "center" },
  picModalContent:   { alignItems: "center", width: "90%", maxWidth: 420 },
  picModalName:      { color: "#fff", fontWeight: "700", fontSize: 17, marginBottom: 4 },
  picModalRole:      { color: "rgba(255,255,255,0.55)", fontSize: 12, marginBottom: 18 },
  picModalImage:     { width: 300, height: 300, borderRadius: 16, borderWidth: 3, borderColor: "rgba(255,255,255,0.15)" },
  picModalClose:     { marginTop: 24, backgroundColor: "rgba(255,255,255,0.14)", borderRadius: 30, paddingHorizontal: 32, paddingVertical: 12, borderWidth: 1, borderColor: "rgba(255,255,255,0.2)" },
  picModalCloseText: { color: "#fff", fontWeight: "700", fontSize: 14 },

  btn:         { backgroundColor: "#1e3a5f", borderRadius: 10, paddingVertical: 12, alignItems: "center" },
  btnText:     { color: "#fff", fontWeight: "700", fontSize: 14 },
  loadingText: { textAlign: "center", color: "#94a3b8", padding: 20, fontSize: 13 },
  empty:       { alignItems: "center", padding: 20 },
  emptyIcon:   { fontSize: 32, marginBottom: 8 },
  emptyText:   { fontSize: 13, color: "#94a3b8", marginBottom: 12 },
  emptyBtn:    { backgroundColor: "#1e3a5f", borderRadius: 10, paddingHorizontal: 20, paddingVertical: 10 },
  emptyBtnText:{ color: "#fff", fontWeight: "700", fontSize: 13 },
});