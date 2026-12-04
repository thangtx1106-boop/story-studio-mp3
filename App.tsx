import React, { Component, ErrorInfo, ReactNode, useCallback, useEffect, useRef, useState } from "react";
import {
  ActivityIndicator,
  Alert,
  KeyboardAvoidingView,
  LayoutChangeEvent,
  Platform,
  Pressable,
  SafeAreaView,
  ScrollView,
  StyleSheet,
  Switch,
  Text,
  TextInput,
  View,
  GestureResponderEvent,
} from "react-native";
import { StatusBar } from "expo-status-bar";
import { Ionicons } from "@expo/vector-icons";
import {
  Audio,
  AVPlaybackStatus,
  InterruptionModeAndroid,
  InterruptionModeIOS,
} from "expo-av";
import * as FileSystem from "expo-file-system/legacy";
import * as Sharing from "expo-sharing";

/* ===================== CẤU HÌNH ===================== */
const API_BASE_URL = "https://your-api-domain.com";
const CREATE_STORY_ENDPOINT = `${API_BASE_URL}/api/create-story-mp3`;
const DEMO_MP3_URL = "https://www.soundhelix.com/examples/mp3/SoundHelix-Song-1.mp3";
const REQUEST_TIMEOUT_MS = 5 * 60 * 1000;
const SEEK_STEP_MS = 10 * 1000;
const APP_VERSION_LABEL = "1.0.1 (build 2)";

const GENRES = ["Kinh dị", "Ngôn tình", "Kiếm hiệp", "Trinh thám", "Thiếu nhi"] as const;
const VOICES = ["Nam trầm", "Nữ truyền cảm", "MC tin tức"] as const;

type Genre = (typeof GENRES)[number];
type Voice = (typeof VOICES)[number];

type GeneratedAudio = {
  localUri: string;
  fileName: string;
  title: string;
  genre: Genre;
  voice: Voice;
  isDemo: boolean;
};

const COLORS = {
  background: "#F5F6FA",
  card: "#FFFFFF",
  primary: "#5B4CF0",
  primaryDark: "#4337C9",
  primarySoft: "#ECEAFE",
  text: "#1C1C28",
  textMuted: "#6B6F80",
  border: "#E3E5EE",
  success: "#14A86B",
  successSoft: "#E3F6EE",
  warning: "#B7791F",
  warningSoft: "#FFF5E0",
  danger: "#D64545",
  dangerSoft: "#FDECEC",
};

/* ===================== TIỆN ÍCH ===================== */
const BASE64_CHARS = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";

function arrayBufferToBase64(buffer: ArrayBuffer): string {
  const bytes = new Uint8Array(buffer);
  const parts: string[] = [];
  const chunkSize = 3 * 4096;
  for (let start = 0; start < bytes.length; start += chunkSize) {
    const end = Math.min(start + chunkSize, bytes.length);
    let chunk = "";
    for (let i = start; i < end; i += 3) {
      const b0 = bytes[i];
      const hasB1 = i + 1 < end;
      const hasB2 = i + 2 < end;
      const b1 = hasB1 ? bytes[i + 1] : 0;
      const b2 = hasB2 ? bytes[i + 2] : 0;
      const triple = (b0 << 16) | (b1 << 8) | b2;
      chunk += BASE64_CHARS[(triple >> 18) & 63];
      chunk += BASE64_CHARS[(triple >> 12) & 63];
      chunk += hasB1 ? BASE64_CHARS[(triple >> 6) & 63] : "=";
      chunk += hasB2 ? BASE64_CHARS[triple & 63] : "=";
    }
    parts.push(chunk);
  }
  return parts.join("");
}

const VIETNAMESE_MAP: Record<string, string> = {
  à: "a", á: "a", ả: "a", ã: "a", ạ: "a", ă: "a", ằ: "a", ắ: "a", ẳ: "a", ẵ: "a", ặ: "a",
  â: "a", ầ: "a", ấ: "a", ẩ: "a", ẫ: "a", ậ: "a", đ: "d",
  è: "e", é: "e", ẻ: "e", ẽ: "e", ẹ: "e", ê: "e", ề: "e", ế: "e", ể: "e", ễ: "e", ệ: "e",
  ì: "i", í: "i", ỉ: "i", ĩ: "i", ị: "i",
  ò: "o", ó: "o", ỏ: "o", õ: "o", ọ: "o", ô: "o", ồ: "o", ố: "o", ổ: "o", ỗ: "o", ộ: "o",
  ơ: "o", ờ: "o", ớ: "o", ở: "o", ỡ: "o", ợ: "o",
  ù: "u", ú: "u", ủ: "u", ũ: "u", ụ: "u", ư: "u", ừ: "u", ứ: "u", ử: "u", ữ: "u", ự: "u",
  ỳ: "y", ý: "y", ỷ: "y", ỹ: "y", ỵ: "y",
};

function slugify(input: string): string {
  const lower = input.toLowerCase();
  let ascii = "";
  for (const ch of lower) {
    ascii += VIETNAMESE_MAP[ch] ?? ch;
  }
  const slug = ascii
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 50);
  return slug.length > 0 ? slug : "truyen-studio";
}

function formatTime(millis: number): string {
  if (!Number.isFinite(millis) || millis < 0) {
    return "00:00";
  }
  const totalSeconds = Math.floor(millis / 1000);
  const hours = Math.floor(totalSeconds / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  const seconds = totalSeconds % 60;
  const mm = String(minutes).padStart(2, "0");
  const ss = String(seconds).padStart(2, "0");
  return hours > 0 ? `${hours}:${mm}:${ss}` : `${mm}:${ss}`;
}

function resolveUrl(url: string): string {
  if (/^https?:\/\//i.test(url)) {
    return url;
  }
  const base = API_BASE_URL.replace(/\/+$/, "");
  const path = url.startsWith("/") ? url : `/${url}`;
  return `${base}${path}`;
}

function extractAudioUrl(data: unknown): string | null {
  if (!data || typeof data !== "object") {
    return null;
  }
  const record = data as Record<string, unknown>;
  const candidates = [record.audioUrl, record.audio_url, record.url, record.mp3Url];
  for (const candidate of candidates) {
    if (typeof candidate === "string" && candidate.trim().length > 0) {
      return candidate.trim();
    }
  }
  if (record.data && typeof record.data === "object") {
    return extractAudioUrl(record.data);
  }
  return null;
}

function getErrorMessage(error: unknown): string {
  if (error instanceof Error) {
    if (error.name === "AbortError") {
      return "Máy chủ phản hồi quá lâu (hết thời gian chờ). Vui lòng thử lại.";
    }
    return error.message;
  }
  return String(error);
}

async function downloadToCache(
  remoteUrl: string,
  fileName: string,
  onProgress: (ratio: number | null) => void
): Promise<string> {
  const cacheDir = FileSystem.cacheDirectory;
  if (!cacheDir) {
    throw new Error("Không truy cập được bộ nhớ tạm của ứng dụng.");
  }
  const targetUri = `${cacheDir}${fileName}`;
  const downloader = FileSystem.createDownloadResumable(
    remoteUrl,
    targetUri,
    {},
    (progress) => {
      const expected = progress.totalBytesExpectedToWrite;
      if (expected > 0) {
        onProgress(Math.min(1, progress.totalBytesWritten / expected));
      } else {
        onProgress(null);
      }
    }
  );
  const result = await downloader.downloadAsync();
  if (!result) {
    throw new Error("Tải file MP3 bị hủy.");
  }
  if (result.status < 200 || result.status >= 300) {
    await FileSystem.deleteAsync(targetUri, { idempotent: true });
    throw new Error(`Không tải được file MP3 (mã lỗi HTTP ${result.status}).`);
  }
  return result.uri;
}

async function writeBinaryToCache(buffer: ArrayBuffer, fileName: string): Promise<string> {
  const cacheDir = FileSystem.cacheDirectory;
  if (!cacheDir) {
    throw new Error("Không truy cập được bộ nhớ tạm của ứng dụng.");
  }
  if (buffer.byteLength === 0) {
    throw new Error("Máy chủ trả về file âm thanh rỗng.");
  }
  const targetUri = `${cacheDir}${fileName}`;
  await FileSystem.writeAsStringAsync(targetUri, arrayBufferToBase64(buffer), {
    encoding: FileSystem.EncodingType.Base64,
  });
  return targetUri;
}

/* ===================== COMPONENT CON ===================== */
type ChipGroupProps<T extends string> = {
  options: readonly T[];
  value: T;
  onChange: (value: T) => void;
  disabled: boolean;
};

function ChipGroup<T extends string>({ options, value, onChange, disabled }: ChipGroupProps<T>) {
  return (
    <View style={styles.chipRow}>
      {options.map((option) => {
        const selected = option === value;
        return (
          <Pressable
            key={option}
            onPress={() => onChange(option)}
            disabled={disabled}
            style={({ pressed }) => [
              styles.chip,
              selected && styles.chipSelected,
              pressed && !selected && styles.chipPressed,
              disabled && styles.disabled,
            ]}
          >
            <Text style={[styles.chipText, selected && styles.chipTextSelected]}>{option}</Text>
          </Pressable>
        );
      })}
    </View>
  );
}

type IconButtonProps = {
  icon: keyof typeof Ionicons.glyphMap;
  label?: string;
  onPress: () => void;
  size?: number;
  primary?: boolean;
  disabled?: boolean;
};

function PlayerButton({ icon, label, onPress, size = 26, primary = false, disabled = false }: IconButtonProps) {
  return (
    <Pressable
      onPress={onPress}
      disabled={disabled}
      style={({ pressed }) => [
        primary ? styles.playButton : styles.seekButton,
        pressed && { opacity: 0.75 },
        disabled && styles.disabled,
      ]}
    >
      <Ionicons name={icon} size={size} color={primary ? "#FFFFFF" : COLORS.primary} />
      {label ? <Text style={styles.seekLabel}>{label}</Text> : null}
    </Pressable>
  );
}

/* ===================== MÀN HÌNH CHÍNH ===================== */
function StoryStudioScreen() {
  const [title, setTitle] = useState("");
  const [prompt, setPrompt] = useState("");
  const [genre, setGenre] = useState<Genre>("Kinh dị");
  const [voice, setVoice] = useState<Voice>("Nam trầm");
  const [demoMode, setDemoMode] = useState(false);

  const [isLoading, setIsLoading] = useState(false);
  const [loadingStep, setLoadingStep] = useState("");
  const [downloadProgress, setDownloadProgress] = useState<number | null>(null);
  const [elapsedSeconds, setElapsedSeconds] = useState(0);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const [audio, setAudio] = useState<GeneratedAudio | null>(null);
  const [isPlaying, setIsPlaying] = useState(false);
  const [isBuffering, setIsBuffering] = useState(false);
  const [positionMillis, setPositionMillis] = useState(0);
  const [durationMillis, setDurationMillis] = useState(0);
  const [isSharing, setIsSharing] = useState(false);
  const [progressBarWidth, setProgressBarWidth] = useState(0);

  const soundRef = useRef<Audio.Sound | null>(null);
  const timerRef = useRef<ReturnType<typeof setInterval> | null>(null);

  useEffect(() => {
    Audio.setAudioModeAsync({
      allowsRecordingIOS: false,
      playsInSilentModeIOS: true,
      staysActiveInBackground: true,
      interruptionModeIOS: InterruptionModeIOS.DoNotMix,
      interruptionModeAndroid: InterruptionModeAndroid.DoNotMix,
      shouldDuckAndroid: true,
      playThroughEarpieceAndroid: false,
    }).catch((error: unknown) => {
      console.warn("Không cấu hình được chế độ âm thanh:", error);
    });

    return () => {
      if (timerRef.current) {
        clearInterval(timerRef.current);
        timerRef.current = null;
      }
      const sound = soundRef.current;
      soundRef.current = null;
      if (sound) {
        sound.unloadAsync().catch(() => undefined);
      }
    };
  }, []);

  const onPlaybackStatusUpdate = useCallback((status: AVPlaybackStatus) => {
    if (!status.isLoaded) {
      if (status.error) {
        setErrorMessage(`Lỗi trình phát: ${status.error}`);
      }
      return;
    }
    setIsPlaying(status.isPlaying);
    setIsBuffering(status.isBuffering);
    setPositionMillis(status.positionMillis);
    if (typeof status.durationMillis === "number") {
      setDurationMillis(status.durationMillis);
    }
    if (status.didJustFinish && !status.isLooping) {
      setIsPlaying(false);
      const sound = soundRef.current;
      if (sound) {
        sound.setStatusAsync({ shouldPlay: false, positionMillis: 0 }).catch(() => undefined);
      }
    }
  }, []);

  const unloadCurrentSound = useCallback(async () => {
    const sound = soundRef.current;
    soundRef.current = null;
    if (sound) {
      try {
        await sound.unloadAsync();
      } catch {
        // Âm thanh cũ đã được giải phóng trước đó.
      }
    }
    setIsPlaying(false);
    setIsBuffering(false);
    setPositionMillis(0);
    setDurationMillis(0);
  }, []);

  const startTimer = () => {
    setElapsedSeconds(0);
    if (timerRef.current) {
      clearInterval(timerRef.current);
    }
    timerRef.current = setInterval(() => {
      setElapsedSeconds((value) => value + 1);
    }, 1000);
  };

  const stopTimer = () => {
    if (timerRef.current) {
      clearInterval(timerRef.current);
      timerRef.current = null;
    }
  };

  const requestStoryFromApi = async (fileName: string): Promise<string> => {
    setLoadingStep("Đang gửi yêu cầu tới máy chủ AI...");
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
    let response: Response;
    try {
      response = await fetch(CREATE_STORY_ENDPOINT, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Accept: "application/json, audio/mpeg, audio/*",
        },
        body: JSON.stringify({
          title: title.trim(),
          prompt: prompt.trim(),
          genre,
          voice,
        }),
        signal: controller.signal,
      });
    } catch (error) {
      clearTimeout(timeoutId);
      if (error instanceof Error && error.name === "AbortError") {
        throw error;
      }
      throw new Error(
        `Không kết nối được tới máy chủ (${API_BASE_URL}). Hãy kiểm tra mạng, địa chỉ API hoặc bật Demo Mode.`
      );
    }

    try {
      if (!response.ok) {
        let detail = "";
        try {
          const text = await response.text();
          try {
            const parsed = JSON.parse(text) as Record<string, unknown>;
            const message = parsed.error ?? parsed.message ?? parsed.detail;
            detail = typeof message === "string" ? message : text;
          } catch {
            detail = text;
          }
        } catch {
          detail = "";
        }
        const trimmed = detail.trim().slice(0, 300);
        throw new Error(
          `Máy chủ báo lỗi HTTP ${response.status}${trimmed.length > 0 ? `: ${trimmed}` : "."}`
        );
      }

      const contentType = (response.headers.get("content-type") ?? "").toLowerCase();

      if (contentType.includes("application/json") || contentType.includes("text/json")) {
        setLoadingStep("Máy chủ đã tạo xong truyện. Đang lấy đường dẫn audio...");
        const data: unknown = await response.json();
        const audioUrl = extractAudioUrl(data);
        if (!audioUrl) {
          throw new Error("Phản hồi JSON không có trường \"audioUrl\".");
        }
        setLoadingStep("Đang tải file MP3 về máy...");
        setDownloadProgress(0);
        return await downloadToCache(resolveUrl(audioUrl), fileName, setDownloadProgress);
      }

      if (
        contentType.includes("audio/") ||
        contentType.includes("application/octet-stream") ||
        contentType.length === 0
      ) {
        setLoadingStep("Đang nhận dữ liệu MP3 từ máy chủ...");
        setDownloadProgress(null);
        const buffer = await response.arrayBuffer();
        setLoadingStep("Đang lưu file MP3 vào bộ nhớ tạm...");
        return await writeBinaryToCache(buffer, fileName);
      }

      const fallbackText = await response.text();
      try {
        const parsed: unknown = JSON.parse(fallbackText);
        const audioUrl = extractAudioUrl(parsed);
        if (audioUrl) {
          setLoadingStep("Đang tải file MP3 về máy...");
          setDownloadProgress(0);
          return await downloadToCache(resolveUrl(audioUrl), fileName, setDownloadProgress);
        }
      } catch {
        // Không phải JSON hợp lệ, báo lỗi định dạng bên dưới.
      }
      throw new Error(`Định dạng phản hồi không được hỗ trợ (${contentType}).`);
    } finally {
      clearTimeout(timeoutId);
    }
  };

  const loadSound = async (localUri: string) => {
    setLoadingStep("Đang chuẩn bị trình phát...");
    const { sound, status } = await Audio.Sound.createAsync(
      { uri: localUri },
      { shouldPlay: false, progressUpdateIntervalMillis: 250 },
      onPlaybackStatusUpdate
    );
    soundRef.current = sound;
    if (status.isLoaded && typeof status.durationMillis === "number") {
      setDurationMillis(status.durationMillis);
    }
  };

  const runGeneration = async () => {
    const trimmedTitle = title.trim();
    const storyTitle = trimmedTitle.length > 0 ? trimmedTitle : demoMode ? "Truyện demo" : "Truyện studio";
    const fileName = `${slugify(storyTitle)}-${Date.now()}.mp3`;

    setIsLoading(true);
    setErrorMessage(null);
    setDownloadProgress(null);
    startTimer();

    try {
      await unloadCurrentSound();
      setAudio(null);

      let localUri: string;
      if (demoMode) {
        setLoadingStep("Demo Mode: đang tải file MP3 mẫu...");
        setDownloadProgress(0);
        localUri = await downloadToCache(DEMO_MP3_URL, fileName, setDownloadProgress);
      } else {
        localUri = await requestStoryFromApi(fileName);
      }

      const info = await FileSystem.getInfoAsync(localUri);
      if (!info.exists || (typeof info.size === "number" && info.size === 0)) {
        throw new Error("File MP3 tải về không hợp lệ.");
      }

      await loadSound(localUri);

      setAudio({
        localUri,
        fileName,
        title: storyTitle,
        genre,
        voice,
        isDemo: demoMode,
      });
    } catch (error) {
      const message = getErrorMessage(error);
      setErrorMessage(message);
      Alert.alert("Không tạo được truyện", message);
    } finally {
      stopTimer();
      setIsLoading(false);
      setLoadingStep("");
      setDownloadProgress(null);
    }
  };

  const handleCreate = () => {
    if (isLoading) {
      return;
    }
    if (!demoMode) {
      if (title.trim().length === 0) {
        Alert.alert("Thiếu tiêu đề", "Vui lòng nhập tiêu đề truyện.");
        return;
      }
      if (prompt.trim().length < 10) {
        Alert.alert("Thiếu nội dung", "Vui lòng nhập ý tưởng hoặc nội dung truyện (ít nhất 10 ký tự).");
        return;
      }
      if (API_BASE_URL.includes("your-api-domain.com")) {
        Alert.alert(
          "Chưa cấu hình máy chủ",
          "API_BASE_URL vẫn là địa chỉ mẫu. Bạn có muốn bật Demo Mode để nghe thử với file MP3 mẫu không?",
          [
            { text: "Huỷ", style: "cancel" },
            { text: "Vẫn gửi", onPress: () => void runGeneration() },
            {
              text: "Bật Demo Mode",
              onPress: () => setDemoMode(true),
            },
          ]
        );
        return;
      }
    }
    void runGeneration();
  };

  const togglePlayPause = async () => {
    const sound = soundRef.current;
    if (!sound) {
      return;
    }
    try {
      const status = await sound.getStatusAsync();
      if (!status.isLoaded) {
        return;
      }
      if (status.isPlaying) {
        await sound.pauseAsync();
      } else {
        const duration = status.durationMillis ?? 0;
        if (duration > 0 && status.positionMillis >= duration - 250) {
          await sound.setPositionAsync(0);
        }
        await sound.playAsync();
      }
    } catch (error) {
      setErrorMessage(`Lỗi trình phát: ${getErrorMessage(error)}`);
    }
  };

  const seekBy = async (deltaMillis: number) => {
    const sound = soundRef.current;
    if (!sound) {
      return;
    }
    try {
      const status = await sound.getStatusAsync();
      if (!status.isLoaded) {
        return;
      }
      const duration = status.durationMillis ?? 0;
      let target = status.positionMillis + deltaMillis;
      target = Math.max(0, target);
      if (duration > 0) {
        target = Math.min(duration, target);
      }
      setPositionMillis(target);
      await sound.setPositionAsync(target);
    } catch (error) {
      setErrorMessage(`Lỗi tua: ${getErrorMessage(error)}`);
    }
  };

  const handleProgressBarLayout = (event: LayoutChangeEvent) => {
    setProgressBarWidth(event.nativeEvent.layout.width);
  };

  const handleProgressBarPress = async (event: GestureResponderEvent) => {
    const sound = soundRef.current;
    if (!sound || progressBarWidth <= 0 || durationMillis <= 0) {
      return;
    }
    const ratio = Math.min(1, Math.max(0, event.nativeEvent.locationX / progressBarWidth));
    const target = Math.floor(durationMillis * ratio);
    setPositionMillis(target);
    try {
      await sound.setPositionAsync(target);
    } catch (error) {
      setErrorMessage(`Lỗi tua: ${getErrorMessage(error)}`);
    }
  };

  const handleSave = async () => {
    if (!audio || isSharing) {
      return;
    }
    setIsSharing(true);
    try {
      const available = await Sharing.isAvailableAsync();
      if (!available) {
        Alert.alert("Không hỗ trợ", "Thiết bị này không hỗ trợ chia sẻ / lưu tệp.");
        return;
      }
      const info = await FileSystem.getInfoAsync(audio.localUri);
      if (!info.exists) {
        Alert.alert("Không tìm thấy file", "File MP3 tạm đã bị xoá. Vui lòng tạo lại truyện.");
        return;
      }
      await Sharing.shareAsync(audio.localUri, {
        mimeType: "audio/mpeg",
        UTI: "public.mp3",
        dialogTitle: `Lưu "${audio.title}"`,
      });
    } catch (error) {
      Alert.alert("Không lưu được file", getErrorMessage(error));
    } finally {
      setIsSharing(false);
    }
  };

  const progressRatio = durationMillis > 0 ? Math.min(1, positionMillis / durationMillis) : 0;
  const inputsDisabled = isLoading;

  return (
    <SafeAreaView style={styles.safeArea}>
      <StatusBar style="dark" />
      <KeyboardAvoidingView
        style={styles.flex}
        behavior={Platform.OS === "ios" ? "padding" : undefined}
      >
        <ScrollView
          contentContainerStyle={styles.scrollContent}
          keyboardShouldPersistTaps="handled"
          keyboardDismissMode="interactive"
        >
          <View style={styles.header}>
            <View style={styles.logo}>
              <Ionicons name="mic" size={24} color="#FFFFFF" />
            </View>
            <View style={styles.flex}>
              <Text style={styles.appName}>Story Studio MP3</Text>
              <Text style={styles.appSubtitle}>Biến ý tưởng thành truyện audio chất lượng studio</Text>
            </View>
          </View>

          <View style={[styles.card, demoMode && styles.demoCard]}>
            <View style={styles.rowBetween}>
              <View style={styles.flex}>
                <Text style={styles.cardTitle}>Chạy thử giao diện (Demo Mode)</Text>
                <Text style={styles.helperText}>
                  Dùng file MP3 mẫu công khai để test nghe thử và lưu file khi chưa có backend.
                </Text>
              </View>
              <Switch
                value={demoMode}
                onValueChange={setDemoMode}
                disabled={inputsDisabled}
                trackColor={{ false: COLORS.border, true: COLORS.primary }}
                thumbColor="#FFFFFF"
                ios_backgroundColor={COLORS.border}
              />
            </View>
          </View>

          <View style={styles.card}>
            <Text style={styles.label}>Tiêu đề truyện</Text>
            <TextInput
              style={styles.input}
              value={title}
              onChangeText={setTitle}
              placeholder="Ví dụ: Bóng ma trong căn nhà cổ"
              placeholderTextColor="#A0A4B5"
              editable={!inputsDisabled}
              maxLength={120}
              returnKeyType="next"
            />

            <Text style={[styles.label, styles.labelSpacing]}>Ý tưởng / Nội dung truyện</Text>
            <TextInput
              style={[styles.input, styles.multilineInput]}
              value={prompt}
              onChangeText={setPrompt}
              placeholder="Mô tả nhân vật, bối cảnh, tình tiết chính... hoặc dán toàn bộ nội dung truyện."
              placeholderTextColor="#A0A4B5"
              editable={!inputsDisabled}
              multiline
              textAlignVertical="top"
              maxLength={20000}
            />
            <Text style={styles.counterText}>{prompt.length.toLocaleString("vi-VN")} / 20.000 ký tự</Text>

            <Text style={[styles.label, styles.labelSpacing]}>Thể loại</Text>
            <ChipGroup options={GENRES} value={genre} onChange={setGenre} disabled={inputsDisabled} />

            <Text style={[styles.label, styles.labelSpacing]}>Giọng đọc</Text>
            <ChipGroup options={VOICES} value={voice} onChange={setVoice} disabled={inputsDisabled} />
          </View>

          <Pressable
            onPress={handleCreate}
            disabled={isLoading}
            style={({ pressed }) => [
              styles.primaryButton,
              pressed && { backgroundColor: COLORS.primaryDark },
              isLoading && styles.primaryButtonLoading,
            ]}
          >
            {isLoading ? (
              <ActivityIndicator color="#FFFFFF" />
            ) : (
              <Ionicons name="sparkles" size={20} color="#FFFFFF" />
            )}
            <Text style={styles.primaryButtonText}>
              {isLoading ? "Đang tạo truyện..." : "Tạo Truyện Studio MP3"}
            </Text>
          </Pressable>

          {isLoading ? (
            <View style={styles.loadingCard}>
              <View style={styles.rowBetween}>
                <Text style={styles.loadingText}>{loadingStep}</Text>
                <Text style={styles.loadingTime}>{elapsedSeconds}s</Text>
              </View>
              <View style={styles.loadingTrack}>
                {downloadProgress !== null ? (
                  <View style={[styles.loadingFill, { width: `${Math.round(downloadProgress * 100)}%` }]} />
                ) : (
                  <View style={[styles.loadingFill, styles.loadingIndeterminate]} />
                )}
              </View>
              <Text style={styles.helperText}>
                {downloadProgress !== null
                  ? `Đã tải ${Math.round(downloadProgress * 100)}%`
                  : "Quá trình tạo truyện có thể mất từ vài chục giây đến vài phút. Vui lòng giữ ứng dụng mở."}
              </Text>
            </View>
          ) : null}

          {errorMessage && !isLoading ? (
            <View style={styles.errorCard}>
              <Ionicons name="alert-circle" size={20} color={COLORS.danger} />
              <Text style={styles.errorText}>{errorMessage}</Text>
            </View>
          ) : null}

          {audio ? (
            <View style={styles.card}>
              <View style={styles.playerHeader}>
                <View style={styles.coverArt}>
                  <Ionicons name="musical-notes" size={28} color={COLORS.primary} />
                </View>
                <View style={styles.flex}>
                  <Text style={styles.playerTitle} numberOfLines={2}>
                    {audio.title}
                  </Text>
                  <Text style={styles.helperText}>
                    {audio.genre} · {audio.voice}
                    {audio.isDemo ? " · Demo" : ""}
                  </Text>
                </View>
                {isBuffering ? <ActivityIndicator color={COLORS.primary} /> : null}
              </View>

              <Pressable
                onLayout={handleProgressBarLayout}
                onPress={handleProgressBarPress}
                style={styles.progressTouchArea}
                hitSlop={{ top: 10, bottom: 10 }}
              >
                <View style={styles.progressTrack}>
                  <View style={[styles.progressFill, { width: `${progressRatio * 100}%` }]} />
                </View>
                <View
                  style={[
                    styles.progressThumb,
                    { left: Math.max(0, progressRatio * progressBarWidth - 7) },
                  ]}
                />
              </Pressable>
              <View style={styles.rowBetween}>
                <Text style={styles.timeText}>{formatTime(positionMillis)}</Text>
                <Text style={styles.timeText}>{formatTime(durationMillis)}</Text>
              </View>

              <View style={styles.controlsRow}>
                <PlayerButton icon="play-back" label="10s" onPress={() => void seekBy(-SEEK_STEP_MS)} />
                <PlayerButton
                  icon={isPlaying ? "pause" : "play"}
                  size={34}
                  primary
                  onPress={() => void togglePlayPause()}
                />
                <PlayerButton icon="play-forward" label="10s" onPress={() => void seekBy(SEEK_STEP_MS)} />
              </View>

              <Pressable
                onPress={() => void handleSave()}
                disabled={isSharing}
                style={({ pressed }) => [
                  styles.saveButton,
                  pressed && { opacity: 0.85 },
                  isSharing && styles.disabled,
                ]}
              >
                {isSharing ? (
                  <ActivityIndicator color={COLORS.success} />
                ) : (
                  <Ionicons name="download-outline" size={20} color={COLORS.success} />
                )}
                <Text style={styles.saveButtonText}>Lưu file MP3 về iPhone</Text>
              </Pressable>
              <Text style={[styles.helperText, styles.centerText]}>
                Chọn "Lưu vào Tệp" (Save to Files) để lưu {audio.fileName} vào ứng dụng Tệp, hoặc chia sẻ qua
                AirDrop, Zalo, Messenger...
              </Text>
            </View>
          ) : null}

          <Text style={styles.footerText}>
            {demoMode ? "Đang ở Demo Mode · Dùng file MP3 mẫu" : `Máy chủ: ${API_BASE_URL}`}
          </Text>
          <Text style={styles.footerText}>Phiên bản {APP_VERSION_LABEL}</Text>
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

/* ===================== BẮT LỖI TOÀN CỤC ===================== */
type ErrorListener = (error: Error) => void;

type GlobalErrorUtils = {
  getGlobalHandler: () => (error: unknown, isFatal?: boolean) => void;
  setGlobalHandler: (handler: (error: unknown, isFatal?: boolean) => void) => void;
};

const errorListeners = new Set<ErrorListener>();
let pendingGlobalError: Error | null = null;

function toError(value: unknown): Error {
  if (value instanceof Error) {
    return value;
  }
  return new Error(typeof value === "string" ? value : JSON.stringify(value));
}

const globalErrorUtils = (globalThis as unknown as { ErrorUtils?: GlobalErrorUtils }).ErrorUtils;
if (globalErrorUtils) {
  const previousHandler = globalErrorUtils.getGlobalHandler();
  globalErrorUtils.setGlobalHandler((error: unknown, isFatal?: boolean) => {
    const normalized = toError(error);
    if (errorListeners.size > 0) {
      errorListeners.forEach((listener) => listener(normalized));
      return;
    }
    if (isFatal) {
      pendingGlobalError = normalized;
      return;
    }
    previousHandler(error, isFatal);
  });
}

function ErrorScreen({ error, onRetry }: { error: Error; onRetry: () => void }) {
  return (
    <SafeAreaView style={styles.safeArea}>
      <ScrollView contentContainerStyle={styles.scrollContent}>
        <View style={styles.errorCard}>
          <Ionicons name="bug" size={22} color={COLORS.danger} />
          <Text style={styles.errorText}>Ứng dụng gặp lỗi khi hiển thị. Hãy chụp màn hình này gửi cho nhà phát triển.</Text>
        </View>
        <View style={styles.card}>
          <Text style={styles.cardTitle}>{error.name}: {error.message}</Text>
          <Text style={styles.helperText}>{(error.stack ?? "").slice(0, 2000)}</Text>
        </View>
        <Pressable onPress={onRetry} style={styles.primaryButton}>
          <Text style={styles.primaryButtonText}>Thử lại</Text>
        </Pressable>
        <Text style={styles.footerText}>Phiên bản {APP_VERSION_LABEL}</Text>
      </ScrollView>
    </SafeAreaView>
  );
}

type ErrorBoundaryState = { error: Error | null };

class AppErrorBoundary extends Component<{ children: ReactNode }, ErrorBoundaryState> {
  state: ErrorBoundaryState = { error: pendingGlobalError };

  private readonly listener: ErrorListener = (error) => {
    this.setState({ error });
  };

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return { error };
  }

  componentDidMount() {
    errorListeners.add(this.listener);
  }

  componentWillUnmount() {
    errorListeners.delete(this.listener);
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error("Lỗi giao diện:", error, info.componentStack);
  }

  private readonly handleRetry = () => {
    pendingGlobalError = null;
    this.setState({ error: null });
  };

  render() {
    if (this.state.error) {
      return <ErrorScreen error={this.state.error} onRetry={this.handleRetry} />;
    }
    return this.props.children;
  }
}

export default function App() {
  return (
    <AppErrorBoundary>
      <StoryStudioScreen />
    </AppErrorBoundary>
  );
}

/* ===================== STYLE ===================== */
const styles = StyleSheet.create({
  flex: {
    flex: 1,
  },
  safeArea: {
    flex: 1,
    backgroundColor: COLORS.background,
  },
  scrollContent: {
    padding: 20,
    paddingBottom: 48,
    gap: 16,
  },
  header: {
    flexDirection: "row",
    alignItems: "center",
    gap: 14,
    marginBottom: 4,
  },
  logo: {
    width: 48,
    height: 48,
    borderRadius: 14,
    backgroundColor: COLORS.primary,
    alignItems: "center",
    justifyContent: "center",
  },
  appName: {
    fontSize: 24,
    fontWeight: "800",
    color: COLORS.text,
  },
  appSubtitle: {
    fontSize: 13,
    color: COLORS.textMuted,
    marginTop: 2,
  },
  card: {
    backgroundColor: COLORS.card,
    borderRadius: 18,
    padding: 18,
    borderWidth: 1,
    borderColor: COLORS.border,
    shadowColor: "#1C1C28",
    shadowOpacity: 0.05,
    shadowRadius: 12,
    shadowOffset: { width: 0, height: 4 },
    elevation: 2,
  },
  demoCard: {
    borderColor: COLORS.warning,
    backgroundColor: COLORS.warningSoft,
  },
  cardTitle: {
    fontSize: 15,
    fontWeight: "700",
    color: COLORS.text,
    marginBottom: 4,
  },
  rowBetween: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 12,
  },
  label: {
    fontSize: 14,
    fontWeight: "700",
    color: COLORS.text,
    marginBottom: 8,
  },
  labelSpacing: {
    marginTop: 18,
  },
  input: {
    borderWidth: 1,
    borderColor: COLORS.border,
    borderRadius: 12,
    paddingHorizontal: 14,
    paddingVertical: 12,
    fontSize: 16,
    color: COLORS.text,
    backgroundColor: "#FAFBFD",
  },
  multilineInput: {
    minHeight: 140,
    maxHeight: 280,
    paddingTop: 12,
  },
  counterText: {
    fontSize: 12,
    color: COLORS.textMuted,
    textAlign: "right",
    marginTop: 6,
  },
  helperText: {
    fontSize: 13,
    color: COLORS.textMuted,
    lineHeight: 18,
  },
  centerText: {
    textAlign: "center",
    marginTop: 10,
  },
  chipRow: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 8,
  },
  chip: {
    paddingHorizontal: 14,
    paddingVertical: 9,
    borderRadius: 999,
    borderWidth: 1,
    borderColor: COLORS.border,
    backgroundColor: "#FFFFFF",
  },
  chipSelected: {
    backgroundColor: COLORS.primary,
    borderColor: COLORS.primary,
  },
  chipPressed: {
    backgroundColor: COLORS.primarySoft,
  },
  chipText: {
    fontSize: 14,
    fontWeight: "600",
    color: COLORS.text,
  },
  chipTextSelected: {
    color: "#FFFFFF",
  },
  disabled: {
    opacity: 0.5,
  },
  primaryButton: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 10,
    backgroundColor: COLORS.primary,
    borderRadius: 16,
    paddingVertical: 17,
    shadowColor: COLORS.primary,
    shadowOpacity: 0.3,
    shadowRadius: 12,
    shadowOffset: { width: 0, height: 6 },
    elevation: 4,
  },
  primaryButtonLoading: {
    backgroundColor: "#8C82F5",
  },
  primaryButtonText: {
    color: "#FFFFFF",
    fontSize: 17,
    fontWeight: "800",
  },
  loadingCard: {
    backgroundColor: COLORS.primarySoft,
    borderRadius: 16,
    padding: 16,
    gap: 10,
  },
  loadingText: {
    flex: 1,
    fontSize: 14,
    fontWeight: "600",
    color: COLORS.primaryDark,
  },
  loadingTime: {
    fontSize: 14,
    fontWeight: "700",
    color: COLORS.primaryDark,
    fontVariant: ["tabular-nums"],
  },
  loadingTrack: {
    height: 6,
    borderRadius: 3,
    backgroundColor: "#D6D2FB",
    overflow: "hidden",
  },
  loadingFill: {
    height: 6,
    borderRadius: 3,
    backgroundColor: COLORS.primary,
  },
  loadingIndeterminate: {
    width: "35%",
    opacity: 0.7,
  },
  errorCard: {
    flexDirection: "row",
    alignItems: "flex-start",
    gap: 10,
    backgroundColor: COLORS.dangerSoft,
    borderRadius: 14,
    padding: 14,
  },
  errorText: {
    flex: 1,
    fontSize: 14,
    color: COLORS.danger,
    lineHeight: 20,
  },
  playerHeader: {
    flexDirection: "row",
    alignItems: "center",
    gap: 14,
    marginBottom: 18,
  },
  coverArt: {
    width: 56,
    height: 56,
    borderRadius: 14,
    backgroundColor: COLORS.primarySoft,
    alignItems: "center",
    justifyContent: "center",
  },
  playerTitle: {
    fontSize: 17,
    fontWeight: "800",
    color: COLORS.text,
    marginBottom: 2,
  },
  progressTouchArea: {
    height: 24,
    justifyContent: "center",
  },
  progressTrack: {
    height: 6,
    borderRadius: 3,
    backgroundColor: COLORS.border,
    overflow: "hidden",
  },
  progressFill: {
    height: 6,
    backgroundColor: COLORS.primary,
  },
  progressThumb: {
    position: "absolute",
    width: 14,
    height: 14,
    borderRadius: 7,
    backgroundColor: COLORS.primary,
    borderWidth: 2,
    borderColor: "#FFFFFF",
    top: 5,
  },
  timeText: {
    fontSize: 12,
    color: COLORS.textMuted,
    fontVariant: ["tabular-nums"],
  },
  controlsRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 28,
    marginTop: 14,
    marginBottom: 20,
  },
  seekButton: {
    width: 60,
    height: 60,
    borderRadius: 30,
    backgroundColor: COLORS.primarySoft,
    alignItems: "center",
    justifyContent: "center",
  },
  seekLabel: {
    fontSize: 10,
    fontWeight: "700",
    color: COLORS.primary,
    marginTop: 1,
  },
  playButton: {
    width: 76,
    height: 76,
    borderRadius: 38,
    backgroundColor: COLORS.primary,
    alignItems: "center",
    justifyContent: "center",
    shadowColor: COLORS.primary,
    shadowOpacity: 0.35,
    shadowRadius: 10,
    shadowOffset: { width: 0, height: 5 },
    elevation: 4,
  },
  saveButton: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 10,
    backgroundColor: COLORS.successSoft,
    borderRadius: 14,
    paddingVertical: 15,
    borderWidth: 1,
    borderColor: COLORS.success,
  },
  saveButtonText: {
    fontSize: 16,
    fontWeight: "800",
    color: COLORS.success,
  },
  footerText: {
    fontSize: 12,
    color: COLORS.textMuted,
    textAlign: "center",
    marginTop: 4,
  },
});
