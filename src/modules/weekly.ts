import { request } from "./api";

export interface Game {
  stage: "start" | "self" | "guess" | "wait_self" | "wait_results" | "results";
  round: number;
  questions: { prompt: string; choices: string[]; reveal?: number[] }[];
  hits: number;
  total: number;
}
export interface Summary {
  id: string;
  status: "pending" | "active" | "final" | "completed" | "cancelled" | "expired" | "declined";
  created_at: string;
  nickname: string;
}
export interface DailyQuestion {
  stage: "self" | "waiting" | "results" | "skipped";
  question: { prompt: string; format: "text" | "single" | "multi" | "scale"; choices: string[] };
  mine?: string;
  peer?: string;
  xp?: number;
}

export interface Match {
  id: string;
  status: "pending" | "active" | "final" | "completed" | "cancelled" | "expired" | "declined";
  chat: string;
  accepted: boolean;
  voted: boolean;
  friends: boolean;
  expires: string;
  final_until: string;
  day: number;
  duration: number;
  streak: number;
  best: number;
  xp: number;
  tasks: number;
  days: number[];
  peer: {uid: string; nickname: string; avatar_url: string | null; common: string[]};
  daily?: DailyQuestion;
  game?: Game;
}
export interface Weekly {
  match?: Match;
  history: Summary[];
}

export type WeeklyAction =
  | { id: string; action: "accept" | "decline" | "cancel" | "finish" | "friend" | "start" | "unblock" }
  | { id: string; action: "skip"; round: number }
  | { id: string; action: "answer"; round: number; text?: string; answers: number[] }
  | { id: string; action: "submit"; round: number; guess: boolean; answers: number[] };

const endpoint = "/profile/weekly";

export const weeklyApi = {
  read(id?: string) {
    const path = id ? endpoint + "?id=" + encodeURIComponent(id) : endpoint;
    return request<Weekly>("GET", path, { cache: "no-store" });
  },
  act(body: WeeklyAction) {
    return request<Weekly>("POST", endpoint, { body });
  },
};
