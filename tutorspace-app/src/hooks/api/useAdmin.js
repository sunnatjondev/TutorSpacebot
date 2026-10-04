import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import {
  fetchAdminDashboard,
  fetchAdminTeachers,
  updateAdminTeacher,
  createAdminTeacherInvite,
  fetchAdminRooms,
  createAdminRoom,
  deleteAdminRoom,
  fetchAdminPayroll,
  markAdminSalaryPaid,
} from '../../lib/backend'

export function useAdminDashboard(telegramId, month, year) {
  return useQuery({
    queryKey: ['admin-dashboard', telegramId, month, year],
    queryFn: () => fetchAdminDashboard(month, year),
    enabled: !!telegramId,
  })
}

export function useAdminTeachers(telegramId) {
  return useQuery({
    queryKey: ['admin-teachers', telegramId],
    queryFn: () => fetchAdminTeachers(),
    enabled: !!telegramId,
  })
}

export function useAdminUpdateTeacher() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: (payload) => updateAdminTeacher(payload),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['admin-teachers'] })
      queryClient.invalidateQueries({ queryKey: ['admin-payroll'] })
    },
  })
}

export function useAdminTeacherInvite() {
  return useMutation({
    mutationFn: (payload) => createAdminTeacherInvite(payload),
  })
}

export function useAdminRooms(telegramId) {
  return useQuery({
    queryKey: ['admin-rooms', telegramId],
    queryFn: () => fetchAdminRooms(),
    enabled: !!telegramId,
  })
}

export function useAdminCreateRoom() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: (payload) => createAdminRoom(payload),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['admin-rooms'] })
      queryClient.invalidateQueries({ queryKey: ['admin-dashboard'] })
    },
  })
}

export function useAdminDeleteRoom() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: (roomId) => deleteAdminRoom(roomId),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['admin-rooms'] })
      queryClient.invalidateQueries({ queryKey: ['admin-dashboard'] })
    },
  })
}

export function useAdminPayroll(telegramId, month, year) {
  return useQuery({
    queryKey: ['admin-payroll', telegramId, month, year],
    queryFn: () => fetchAdminPayroll(month, year),
    enabled: !!telegramId,
  })
}

export function useAdminMarkSalaryPaid() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: (payload) => markAdminSalaryPaid(payload),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['admin-payroll'] })
      queryClient.invalidateQueries({ queryKey: ['admin-dashboard'] })
    },
  })
}
