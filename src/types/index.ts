export interface Location {
    latitude: number;
    longitude: number;
    latitudeDelta?: number;
    longitudeDelta?: number;
  }

  export interface SavedLocation extends Location {
    id: number;
    name: string;
    type: string;
    description: string | null;
  }

  export interface LocationDetail {
    id: number;
    title: string;
    type: string;
    description: string | null;
    pinColor: string;
  }

  export interface LocationFormData {
    name: string;
    type: string;
    latitude: number;
    longitude: number;
    // API/domain shape: optional description is `null` when absent (never `undefined`).
    // UI inputs may collect an empty string; convert to `null` before sending.
    description: string | null;
  }
  export interface ExtendedUserInfo {
    access_token?: string;
    refresh_token?: string;
    number_of_children?: number;
    children?: number[];
    isAdmin?: boolean;
    name?: string;
    email?: string;
    user?: {
      name?: string;
      email?: string;
    };
    [key: string]: any; // Allow for additional properties
  }

  export interface RecordingState {
    isRecording: boolean;
    isPaused: boolean;
    recordingStartTime: number | null;
    recordingDuration: number;
    recordingPath: string | null;
    error: string | null;
  }

  export interface RecordingSession {
    id: string;
    filePath: string;
    startTime: number;
    endTime: number | null;
    duration: number;
    childId: number;
    serverRecordingId?: number;
    uploadStatus?: 'local' | 'uploading' | 'queued' | 'processing' | 'completed' | 'failed';
    uploadError?: string;
    analysis?: RecordingAnalysis;
    location: {
      latitude: number;
      longitude: number;
      locationName?: string;
    } | null;
  }

  export interface RecordingAnalysis {
    transcript: string | null;
    classificationMethod: string | null;
    metrics: {
      durationSeconds: number | null;
      wordCount: number | null;
      wordsPerMinute: number | null;
    };
    categories: {
      wordCounts: Record<string, number>;
      percentages: Record<string, number>;
      wordsPerMinute: Record<string, number | null>;
    };
    segments: Array<{
      text: string;
      category: 'science' | 'social' | 'literature' | 'language';
      startIndex: number;
      endIndex: number;
    }>;
  }
