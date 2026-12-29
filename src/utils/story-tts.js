/**
 * دين (Deen) — Story Voice Narration Engine (Native Android TTS + Web Speech Fallback)
 * Reads Prophets' stories chapter-by-chapter with live chapter tracking, speed control,
 * and automatic conflict prevention with Quran audio playback.
 */

import { Capacitor } from '@capacitor/core';
import { audioPlayer } from '../api/audio.js';

const SPEED_STEPS = [0.85, 1.0, 1.15, 1.3];

function splitIntoSpeakableChunks(text, maxLen = 3000) {
  const clean = String(text || '').replace(/\s+/g, ' ').trim();
  if (!clean) return [];
  if (clean.length <= maxLen) return [clean];
  const chunks = [];
  let rest = clean;
  while (rest.length > maxLen) {
    let cut = rest.lastIndexOf('.', maxLen);
    if (cut < maxLen * 0.4) cut = rest.lastIndexOf('،', maxLen);
    if (cut < maxLen * 0.4) cut = rest.lastIndexOf(' ', maxLen);
    if (cut < 1) cut = maxLen;
    chunks.push(rest.slice(0, cut + 1).trim());
    rest = rest.slice(cut + 1).trim();
  }
  if (rest) chunks.push(rest);
  return chunks;
}

class StoryNarrator {
  constructor() {
    this.segments = [];
    this.segmentIndex = 0;
    this.chunks = [];
    this.chunkIndex = 0;
    this.isActive = false;
    this.isPlaying = false;
    this.isPaused = false;
    this.rate = 1.0;
    this.opId = 0;
    this.activeUtteranceId = '';
    this.onStateChange = null;
    this._nativeListenerAttached = false;
  }

  _useNativeTts() {
    return Boolean(
      Capacitor.isNativePlatform() &&
        Capacitor.Plugins?.DeenSystem?.ttsSpeak &&
        Capacitor.Plugins?.DeenSystem?.ttsStop
    );
  }

  _ensureNativeListener() {
    if (this._nativeListenerAttached || !Capacitor.Plugins?.DeenSystem?.addListener) return;
    this._nativeListenerAttached = true;
    Capacitor.Plugins.DeenSystem.addListener('ttsState', (ev) => {
      if (!this.isActive || !this.isPlaying || this.isPaused) return;
      if (!ev || ev.utteranceId !== this.activeUtteranceId) return;
      if (ev.state === 'done') {
        this._advanceAfterChunk();
      } else if (ev.state === 'error') {
        this.stop();
      }
    });
  }

  _notify() {
    if (typeof this.onStateChange === 'function') {
      this.onStateChange(this.getState());
    }
  }

  getState() {
    const seg = this.segments[this.segmentIndex] || null;
    return {
      isActive: this.isActive,
      isPlaying: this.isPlaying,
      isPaused: this.isPaused,
      segmentIndex: this.segmentIndex,
      totalSegments: this.segments.length,
      segmentTitle: seg?.title || '',
      rate: this.rate,
    };
  }

  start(segments, startIndex = 0, onStateChange = null) {
    if (!Array.isArray(segments) || segments.length === 0) return;
    if (audioPlayer && audioPlayer.isPlaying) {
      try {
        audioPlayer.pause();
      } catch {}
    }

    this.segments = segments;
    this.segmentIndex = Math.max(0, Math.min(segments.length - 1, startIndex));
    this.onStateChange = onStateChange;
    this.isActive = true;
    this.isPlaying = true;
    this.isPaused = false;
    this._speakCurrentSegment();
  }

  _speakCurrentSegment() {
    const seg = this.segments[this.segmentIndex];
    if (!seg) {
      this.stop();
      return;
    }
    const fullText = seg.title ? `${seg.title}. ${seg.text}` : seg.text;
    this.chunks = splitIntoSpeakableChunks(fullText);
    this.chunkIndex = 0;
    this._speakCurrentChunk();
  }

  _speakCurrentChunk() {
    if (!this.isActive || !this.isPlaying || this.isPaused) return;
    const text = this.chunks[this.chunkIndex];
    if (!text) {
      this._advanceAfterChunk();
      return;
    }

    this.opId++;
    const myOp = this.opId;
    const uttId = `story_${myOp}_${this.segmentIndex}_${this.chunkIndex}`;
    this.activeUtteranceId = uttId;
    this._notify();

    if (this._useNativeTts()) {
      this._ensureNativeListener();
      Capacitor.Plugins.DeenSystem.ttsSpeak({
        text,
        lang: 'ar',
        rate: this.rate,
        utteranceId: uttId,
      }).catch(() => {
        if (this.opId === myOp) this.stop();
      });
      return;
    }

    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      try {
        window.speechSynthesis.cancel();
        const utter = new SpeechSynthesisUtterance(text);
        utter.lang = 'ar-EG';
        utter.rate = this.rate;
        const voices = window.speechSynthesis.getVoices?.() || [];
        const arVoice =
          voices.find((v) => /ar-EG/i.test(v.lang)) ||
          voices.find((v) => /^ar/i.test(v.lang));
        if (arVoice) utter.voice = arVoice;
        utter.onend = () => {
          if (this.opId === myOp && this.isActive && this.isPlaying && !this.isPaused) {
            this._advanceAfterChunk();
          }
        };
        utter.onerror = () => {
          if (this.opId === myOp && this.isActive) {
            this.stop();
          }
        };
        window.speechSynthesis.speak(utter);
      } catch {
        this.stop();
      }
      return;
    }

    this.stop();
  }

  _advanceAfterChunk() {
    if (!this.isActive || !this.isPlaying || this.isPaused) return;
    if (this.chunkIndex + 1 < this.chunks.length) {
      this.chunkIndex++;
      this._speakCurrentChunk();
      return;
    }
    if (this.segmentIndex + 1 < this.segments.length) {
      this.segmentIndex++;
      this._speakCurrentSegment();
      return;
    }
    this.stop();
  }

  _haltOutputOnly() {
    this.opId++;
    this.activeUtteranceId = '';
    if (this._useNativeTts()) {
      Capacitor.Plugins.DeenSystem.ttsStop().catch(() => {});
    } else if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      try {
        window.speechSynthesis.cancel();
      } catch {}
    }
  }

  togglePause() {
    if (!this.isActive) return;
    if (this.isPaused) {
      this.isPaused = false;
      this.isPlaying = true;
      this._speakCurrentChunk();
    } else {
      this.isPaused = true;
      this.isPlaying = false;
      this._haltOutputOnly();
      this._notify();
    }
  }

  next() {
    if (!this.isActive) return;
    if (this.segmentIndex + 1 >= this.segments.length) return;
    this.segmentIndex++;
    this.isPaused = false;
    this.isPlaying = true;
    this._speakCurrentSegment();
  }

  prev() {
    if (!this.isActive) return;
    this.segmentIndex = Math.max(0, this.segmentIndex - 1);
    this.isPaused = false;
    this.isPlaying = true;
    this._speakCurrentSegment();
  }

  cycleRate() {
    const idx = SPEED_STEPS.indexOf(this.rate);
    this.rate = SPEED_STEPS[(idx + 1) % SPEED_STEPS.length];
    if (this.isActive && this.isPlaying && !this.isPaused) {
      this._speakCurrentChunk();
    } else {
      this._notify();
    }
    return this.rate;
  }

  stop() {
    const wasActive = this.isActive;
    this.isActive = false;
    this.isPlaying = false;
    this.isPaused = false;
    this.segments = [];
    this.chunks = [];
    this.segmentIndex = 0;
    this.chunkIndex = 0;
    this._haltOutputOnly();
    if (wasActive) this._notify();
    this.onStateChange = null;
  }
}

export const storyNarrator = new StoryNarrator();
