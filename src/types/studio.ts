export interface VideoT {
  id: string;
  filename: string;
  durationSec: number;
  width: number;
  height: number;
  fps: number;
  sizeMb: number;
  status: string;
  createdAt: string;
  clips?: { id: string; status: string; score: number }[];
  jobs?: JobT[];
}

export interface JobT {
  id: string;
  status: string;
  stage: string;
  progress: number;
  message: string;
  error?: string | null;
  stagesLog?: unknown;
}

export interface BrowsHuntT {
  kick_channels?: {
    channel: string;
    kickUrl: string;
    vodsUrl: string;
    cardText: string;
    gta6: boolean;
    mixed: boolean;
  }[];
  kick_vods?: { channel: string; url: string; title: string }[];
  youtube?: { url: string; title: string }[];
  kick_error?: string;
  youtube_error?: string;
  query?: string;
  at?: string;
}

export interface CandidateT {
  id: string;
  startSec: number;
  endSec: number;
  framePath: string;
  heuristicScore: number;
  glmScore: number | null;
  glmReason: string | null;
  finalScore: number;
  selected: boolean;
}

export interface ClipT {
  id: string;
  videoId: string;
  startSec: number;
  endSec: number;
  path: string;
  thumbPath: string;
  title: string;
  description: string;
  hashtags: string;
  score: number;
  status: string;
  video?: { filename: string };
  youtubeId?: string | null;
  publishedAt?: string | null;
  audience?: string | null;
}

export interface YtVideoMetaT {
  videoId: string;
  url: string;
  kind: string;
  title: string;
  channel: string;
  channelUrl: string;
  thumbnail: string;
  durationSec: number | null;
  availability: string;
  liveStatus: string | null;
  license: string | null;
  wasLive: boolean | null;
  downloadable: boolean;
  blockedReason: string | null;
  needsCookies: boolean;
  source?: string;
}

export interface SettingsT {
  clipMinDuration: number;
  clipMaxDuration: number;
  chunkSeconds: number;
  sceneThreshold: number;
  watermarkText: string;
  outputWidth: number;
  outputHeight: number;
  maxClips: number;
  subtitlesEnabled: boolean;
  quality: string;
  cleanupTmpHours: number;
  glmTextModel: string;
  glmVisionModel: string;
  aiEnabled: boolean;
  ytClientId: string;
  ytClientSecret: string;
  ytRefreshToken: string;
  ytAccessToken: string;
  ytPrivacy: string;
  ytAutoPublish: boolean;
  storageUploadEnabled?: boolean;
  storageDeleteLocalAfterUpload?: boolean;
  storageRetentionDays?: number;
  storageAccessKey?: string;
  storageSecretKey?: string;
  storageBucket?: string;
  storageEndpoint?: string;
  browsQuery?: string;
  browsDashboard?: boolean;
  captionsEnabled?: boolean;
  verticalFraming?: string;
}

export type StorageObjT = {
  key: string;
  sizeBytes: number;
  sizeMb: number;
  lastModified: string;
  isVideo: boolean;
  videoId?: string | null;
};

export type StorageVideoT = {
  id: string;
  filename: string;
  status: string;
  sizeMb: number;
  durationSec: number;
  createdAt: string;
  localExists: boolean;
  storageKey: string | null;
  storageStatus: string;
  storageUploadedAt: string | null;
  storageError: string | null;
  uploading: boolean;
  progress: { kind: string; percent: number; mb: number; totalMb: number } | null;
};

export type StorageDataT = {
  configured: boolean;
  provider: string | null;
  bucket: string | null;
  prefix: string | null;
  endpoint: string | null;
  usage: { objects: number; totalMb: number; videos: number };
  listing: StorageObjT[];
  listingError: string | null;
  videos: StorageVideoT[];
  staleReset: number;
  settings: {
    storageUploadEnabled: boolean;
    storageDeleteLocalAfterUpload: boolean;
    storageRetentionDays: number;
  };
};

export type StorageTestT = {
  ok: boolean;
  configured: boolean;
  provider: string | null;
  steps: { name: string; ok: boolean; detail: string; ms?: number }[];
};

export type TgStatusT = {
  enabled: boolean;
  configured: boolean;
  connection: { ok: boolean; username?: string; error?: string } | null;
  chatId: string;
  chunkSizeMb: number;
  deleteLocalAfterUpload: boolean;
  retentionDays: number;
  controlBot: { configured: boolean; running: boolean; adminPaired: boolean };
  counts: { clips: number; chunks: number; storedBytesMb: number; failed: number; storedClips: number };
  transfers: { ref: string; kind: string; kindOp: string; percent: number; chunksDone: number; chunksTotal: number }[];
  diskFreeGb: number;
  logs: { ts: string; clipRef: string; level: string; message: string }[];
};

export type TgClipT = {
  id: string;
  kind: string;
  clipId: string;
  filename: string;
  sizeMb: number;
  sha256: string;
  totalChunks: number;
  uploadedChunks: number;
  status: string;
  error: string | null;
  localDeleted: boolean;
  restoredPath: string | null;
  uploadedAt: string | null;
  createdAt: string;
  chunks: { index: number; status: string; sizeBytes: number; sha256: string; attempts: number; error: string | null }[];
};

export type TgDataT = {
  status: TgStatusT;
  clips: TgClipT[];
  settings: {
    tgStorageEnabled: boolean;
    tgStorageBotToken: string;
    tgControlBotToken: string;
    tgChatId: string;
    tgAdminChatId: string;
    tgChunkSizeMb: number;
    tgDeleteLocalAfterUpload: boolean;
    tgRetentionDays: number;
  };
  bot: { running: boolean; adminPaired: boolean; botUsername?: string };
};

export type TgTestT = {
  ok: boolean;
  steps: { name: string; ok: boolean; detail: string; ms?: number }[];
};

export type StatsT = {
  videoCount: number;
  clipCount: number;
  approved: number;
  rejected: number;
  pending: number;
  totalMinutes: number;
  totalGb: number;
  avgScore: number;
  pipelineBusy: boolean;
  failed: number;
  processing: number;
};

export type AudienceKeyT = 'international' | 'arabic';

export interface AudiencePackT {
  key: AudienceKeyT;
  emoji: string;
  name: string;
  nameEn: string;
  badge: string;
  language: string;
  description: string;
  uiAccent: string;
  chipColor: string;
  buttonGradient: string;
  borderActive: string;
  sampleTitle: string;
  hashtagCount: number;
  topHashtags: string[];
  hashtags: string[];
  cta: string;
  slots: { label: string; hourLocal: number; reason: string }[];
  applied: number;
}

export interface TermLine {
  ts: string;
  stage: string;
  msg: string;
  kind?: string;
}

export interface SysStatsT {
  cpuPercent: number;
  cores: number;
  memTotalMb: number;
  memUsedMb: number;
  memPercent: number;
  disk: { totalGb: number; usedGb: number; freeGb: number; percent: number };
  uptimeSec: number;
  load1: number;
  nodeVer: string;
  platform: string;
  processes: { pid: number; cmd: string }[];
}

export type SectionId =
  | 'dashboard'
  | 'import'
  | 'youtube'
  | 'analysis'
  | 'highlights'
  | 'studio'
  | 'export'
  | 'hunter'
  | 'schedule'
  | 'storage'
  | 'telegram'
  | 'brows'
  | 'mcp'
  | 'saas'
  | 'settings';
