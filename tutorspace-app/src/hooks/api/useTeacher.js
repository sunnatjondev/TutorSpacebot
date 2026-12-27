import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import {
  fetchTeacherDashboard,
  fetchTeacherGroups,
  fetchTeacherPayments,
  fetchTeacherSchedule,
  fetchTeacherAnalytics,
  createGroup as apiCreateGroup,
  deleteGroup as apiDeleteGroup,
  createSession as apiCreateSession,
  updateSessionStatus as apiUpdateSessionStatus,
  deleteSession as apiDeleteSession,
  recordPayment as apiRecordPayment,
  voidPayment as apiVoidPayment,
  createPayment as apiCreatePayment,
  fetchBillingStatus,
  createBillingOrder,
  submitBillingPayment,
  cancelBillingOrder,
  toggleAutoRenew,
  fetchTeacherExport,
  fetchTeacherSalary,
} from '../../lib/backend'

export function useTeacherDashboard(telegramId, month, year) {
  return useQuery({
    queryKey: ['teacher-dashboard', telegramId, month, year],
    queryFn: () => fetchTeacherDashboard(month, year),
    enabled: !!telegramId,
  })
}

export function useTeacherAnalytics(telegramId) {
  return useQuery({
    queryKey: ['teacher-analytics', telegramId],
    queryFn: () => fetchTeacherAnalytics(),
    enabled: !!telegramId,
  })
}

export function useTeacherGroups(telegramId) {
  return useQuery({
    queryKey: ['teacher-groups', telegramId],
    queryFn: async () => {
      const { groups } = await fetchTeacherGroups()
      return groups
    },
    enabled: !!telegramId,
  })
}

export function useTeacherPayments(telegramId, filter = 'all') {
  return useQuery({
    queryKey: ['teacher-payments', telegramId, filter],
    queryFn: async () => {
      const { payments } = await fetchTeacherPayments(filter)
      return payments
    },
    enabled: !!telegramId,
  })
}

export function useTeacherSchedule(telegramId, weekStart) {
  return useQuery({
    queryKey: ['teacher-schedule', telegramId, weekStart],
    queryFn: async () => {
      const { sessions } = await fetchTeacherSchedule(weekStart)
      return sessions
    },
    enabled: !!telegramId,
  })
}

export function useTeacherAllSessions(telegramId) {
  return useQuery({
    queryKey: ['teacher-all-sessions', telegramId],
    queryFn: async () => {
      const { sessions } = await fetchTeacherSchedule(undefined, true)
      return sessions || []
    },
    enabled: !!telegramId,
  })
}

export function useCreateGroup() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: async ({ name, subject }) => {
      const { group } = await apiCreateGroup({ name, subject })
      return group
    },
    onSuccess: (data, { telegramId }) => {
      queryClient.invalidateQueries({ queryKey: ['teacher-groups', telegramId] })
      queryClient.invalidateQueries({ queryKey: ['teacher-dashboard', telegramId] })
    },
  })
}

export function useDeleteGroup() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: async (groupId) => {
      await apiDeleteGroup(groupId)
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['teacher-groups'] })
      queryClient.invalidateQueries({ queryKey: ['teacher-dashboard'] })
    },
  })
}

export function useCreateSession() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: async ({ groupId, scheduledAt, durationMin = 90, telegramId, weekStart }) => {
      const { session } = await apiCreateSession({ groupId, scheduledAt, durationMin })
      return { session, telegramId, weekStart }
    },
    onSuccess: (data) => {
      const { telegramId, weekStart } = data
      if (telegramId) {
        queryClient.invalidateQueries({ queryKey: ['teacher-schedule', telegramId, weekStart] })
        queryClient.invalidateQueries({ queryKey: ['teacher-schedule', telegramId] })
      }
      queryClient.invalidateQueries({ queryKey: ['student-schedule'] })
      queryClient.invalidateQueries({ queryKey: ['teacher-groups'] })
      queryClient.invalidateQueries({ queryKey: ['student-groups'] })
    },
  })
}

export function useUpdateSession() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: async ({ sessionId, status, notes, telegramId, weekStart }) => {
      const { session } = await apiUpdateSessionStatus({ sessionId, status, notes })
      return { session, telegramId, weekStart }
    },
    onSuccess: (data) => {
      const { telegramId, weekStart } = data
      if (telegramId) {
        queryClient.invalidateQueries({ queryKey: ['teacher-schedule', telegramId, weekStart] })
        queryClient.invalidateQueries({ queryKey: ['teacher-schedule', telegramId] })
      }
      queryClient.invalidateQueries({ queryKey: ['student-schedule'] })
      queryClient.invalidateQueries({ queryKey: ['teacher-groups'] })
      queryClient.invalidateQueries({ queryKey: ['student-groups'] })
      queryClient.invalidateQueries({ queryKey: ['teacher-dashboard'] })
    },
  })
}

export function useDeleteSession() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: async ({ sessionId, telegramId, weekStart }) => {
      await apiDeleteSession(sessionId)
      return { telegramId, weekStart }
    },
    onSuccess: (data) => {
      const { telegramId, weekStart } = data
      if (telegramId) {
        queryClient.invalidateQueries({ queryKey: ['teacher-schedule', telegramId, weekStart] })
        queryClient.invalidateQueries({ queryKey: ['teacher-schedule', telegramId] })
      }
      queryClient.invalidateQueries({ queryKey: ['student-schedule'] })
      queryClient.invalidateQueries({ queryKey: ['teacher-groups'] })
      queryClient.invalidateQueries({ queryKey: ['student-groups'] })
      queryClient.invalidateQueries({ queryKey: ['teacher-dashboard'] })
    },
  })
}

function invalidatePaymentQueries(queryClient) {
  queryClient.invalidateQueries({ queryKey: ['teacher-payments'] })
  queryClient.invalidateQueries({ queryKey: ['teacher-dashboard'] })
  queryClient.invalidateQueries({ queryKey: ['teacher-groups'] })
  queryClient.invalidateQueries({ queryKey: ['student-payments'] })
  queryClient.invalidateQueries({ queryKey: ['group-detail'] })
}

export function useMarkPaymentPaid() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: async ({ paymentId, amount, method = 'cash', note = '' }) => {
      if (amount !== undefined && amount !== null && amount !== '') {
        return apiRecordPayment({ paymentId, amount: Number(amount), method, note })
      }
      return apiRecordPayment({ paymentId, method, note })
    },
    onSuccess: () => {
      invalidatePaymentQueries(queryClient)
    },
  })
}

export function useRecordPayment() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: async ({ paymentId, amount, method = 'cash', note = '' }) => {
      const payload = { paymentId, method, note }
      if (amount !== undefined && amount !== null && amount !== '') payload.amount = Number(amount)
      return apiRecordPayment(payload)
    },
    onSuccess: () => {
      invalidatePaymentQueries(queryClient)
    },
  })
}

export function useVoidPayment() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: async ({ paymentId, reason }) => apiVoidPayment({ paymentId, reason }),
    onSuccess: () => {
      invalidatePaymentQueries(queryClient)
    },
  })
}

export function useCreatePayment() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: async ({ studentId, groupId, teacherId, amount, month }) => {
      const { payment } = await apiCreatePayment({ studentId, groupId, teacherId, amount, month })
      return payment
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['teacher-payments'] })
      queryClient.invalidateQueries({ queryKey: ['group-detail'] })
    },
  })
}

// ─── Billing Hooks ──────────────────────────────────────────

export function useBillingStatus(telegramId) {
  return useQuery({
    queryKey: ['billing-status', telegramId],
    queryFn: async () => {
      const data = await fetchBillingStatus()
      if (!data.ok) throw new Error(data.error || 'Failed to fetch billing status')
      return data
    },
    enabled: !!telegramId,
  })
}

export function useCreateBillingOrder() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: (payload) => createBillingOrder(payload),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['billing-status'] })
    },
  })
}

export function useSubmitBillingPayment() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: (payload) => submitBillingPayment(payload),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['billing-status'] })
    },
  })
}

export function useCancelBillingOrder() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: (orderId) => cancelBillingOrder(orderId),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['billing-status'] })
    },
  })
}

export function useToggleAutoRenew() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: ({ autoRenew }) => toggleAutoRenew(autoRenew),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['billing-status'] })
    }
  })
}

export function useExportData() {
  return useMutation({
    mutationFn: async ({ type }) => {
      const result = await fetchTeacherExport(type)
      if (!result.ok) throw new Error(result.message || 'Export failed')
      return result
    }
  })
}

export function useTeacherSalary(telegramId, month, year) {
  return useQuery({
    queryKey: ['teacher-salary', telegramId, month, year],
    queryFn: () => fetchTeacherSalary(month, year),
    enabled: !!telegramId,
  })
}

