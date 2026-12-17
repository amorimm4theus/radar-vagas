// Hooks do perfil, do envio automático e das respostas lembradas.
import type { Profile } from "@radar/contracts";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  deleteAnswer,
  getAnswers,
  getAutoSubmit,
  getProfile,
  saveAnswer,
  saveProfile,
} from "../api/client";
import { keys } from "../api/keys";

export const useProfile = () => useQuery({ queryKey: keys.profile, queryFn: getProfile });

export function useSaveProfile() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (profile: Profile) => saveProfile(profile),
    onSuccess: (data) => {
      qc.setQueryData(keys.profile, data);
      void qc.invalidateQueries({ queryKey: keys.autoSubmit });
    },
  });
}

export const useAutoSubmit = () => useQuery({ queryKey: keys.autoSubmit, queryFn: getAutoSubmit });

export const useAnswers = () => useQuery({ queryKey: keys.answers, queryFn: getAnswers });

export function useSaveAnswer() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (v: { question: string; answer: string }) => saveAnswer(v.question, v.answer),
    onSuccess: () => void qc.invalidateQueries({ queryKey: keys.answers }),
  });
}

export function useDeleteAnswer() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: deleteAnswer,
    onSuccess: () => void qc.invalidateQueries({ queryKey: keys.answers }),
  });
}
