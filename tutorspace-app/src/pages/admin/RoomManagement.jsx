import { useState } from 'react'
import {
  Building2,
  Plus,
  Trash2,
  Users,
  Layers,
  ChevronRight,
} from 'lucide-react'
import { BottomNav } from '../../components/layout/BottomNav'
import { Modal } from '../../components/ui/Modal'
import { QueryErrorState } from '../../components/ui/m3/QueryErrorState'
import { useTelegram } from '../../hooks/useTelegram'
import { useI18n } from '../../i18n/index.jsx'
import {
  useAdminRooms,
  useAdminCreateRoom,
  useAdminDeleteRoom,
} from '../../hooks/api/useAdmin'

export default function RoomManagement() {
  const { user, haptic } = useTelegram()
  const { lang } = useI18n()

  const { data: roomsData, isLoading, isError, error, refetch, isFetching } = useAdminRooms(user?.id)
  const createRoomMutation = useAdminCreateRoom()
  const deleteRoomMutation = useAdminDeleteRoom()

  const [addModalOpen, setAddModalOpen] = useState(false)
  const [roomName, setRoomName] = useState('')
  const [roomCapacity, setRoomCapacity] = useState('15')
  const [roomColor, setRoomColor] = useState('blue')

  const rooms = roomsData?.rooms || []

  const handleCreateRoom = async () => {
    if (!roomName.trim()) return
    haptic?.medium()
    try {
      await createRoomMutation.mutateAsync({
        name: roomName.trim(),
        capacity: Number(roomCapacity) || 15,
        color: roomColor,
      })
      haptic?.success?.()
      setRoomName('')
      setRoomCapacity('15')
      setAddModalOpen(false)
    } catch {
      haptic?.error?.()
      alert(lang === 'ru' ? 'Ошибка создания кабинета' : 'Xona yaratishda xatolik yuz berdi')
    }
  }

  const handleDeleteRoom = async (roomId) => {
    if (!confirm(lang === 'ru' ? 'Удалить этот кабинет?' : 'Ushbu xonani o\'chirmoqchimisiz?')) return
    haptic?.warning?.()
    try {
      await deleteRoomMutation.mutateAsync(roomId)
      haptic?.success?.()
    } catch {
      haptic?.error?.()
      alert(lang === 'ru' ? 'Ошибка при удалении' : 'O\'chirishda xatolik yuz berdi')
    }
  }

  return (
    <div className="min-h-screen bg-surface-lowest pb-28 text-on-surface">
      {/* Top Header */}
      <header className="sticky top-0 z-20 border-b border-outline-variant/30 bg-surface/80 px-5 py-4 backdrop-blur-md">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-3">
            <div className="flex h-11 w-11 items-center justify-center rounded-2xl bg-primary/10 text-primary shadow-glow-sm">
              <Building2 size={24} />
            </div>
            <div>
              <h1 className="text-lg font-bold text-on-surface">
                {lang === 'ru' ? 'Кабинеты и Аудитории' : 'Xonalar va Auditoriyalar'}
              </h1>
              <p className="text-xs text-on-surface-variant">
                {lang === 'ru' ? 'Управление помещениями центра' : 'Markaz xonalari va sig\'imi'}
              </p>
            </div>
          </div>
          <button
            onClick={() => {
              haptic?.medium()
              setAddModalOpen(true)
            }}
            className="flex items-center gap-1.5 rounded-full bg-brand px-3.5 py-2 text-xs font-bold text-on-brand shadow-sm active:scale-95 transition-[transform,background-color,color,border-color,opacity]"
          >
            <Plus size={16} />
            <span>{lang === 'ru' ? 'Добавить' : 'Qo\'shish'}</span>
          </button>
        </div>
      </header>

      <main className="space-y-4 px-5 pt-4">
        {isError && !roomsData ? (
          <QueryErrorState error={error} onRetry={refetch} retrying={isFetching} />
        ) : isLoading ? (
          <div className="py-12 text-center text-on-surface-variant text-sm animate-pulse">
            {lang === 'ru' ? 'Загрузка аудиторий...' : 'Xonalar yuklanmoqda...'}
          </div>
        ) : rooms.length === 0 ? (
          <div className="rounded-3xl border border-dashed border-outline-variant/60 p-8 text-center text-on-surface-variant">
            <Building2 size={36} className="mx-auto mb-3 opacity-40 text-brand" />
            <p className="text-sm font-bold text-on-surface">
              {lang === 'ru' ? 'Кабинеты еще не созданы' : 'Markazda hali xonalar yo\'q'}
            </p>
            <p className="mt-1 text-xs text-on-surface-variant">
              {lang === 'ru'
                ? 'Добавьте аудитории, чтобы привязывать к ним группы и занятия.'
                : 'Darslar va guruhlarni biriktirish uchun yangi xona qo\'shing.'}
            </p>
          </div>
        ) : (
          <div className="space-y-3">
            {rooms.map((room) => {
              const activeGroups = room.groups || []

              return (
                <div
                  key={room.id}
                  className="rounded-3xl border border-outline-variant/40 bg-surface-container-low p-4 shadow-sm"
                >
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-3">
                      <div className="flex h-10 w-10 items-center justify-center rounded-2xl bg-brand/10 text-brand font-bold text-sm">
                        {room.name.slice(0, 2).toUpperCase()}
                      </div>
                      <div>
                        <h2 className="text-sm font-bold text-on-surface">{room.name}</h2>
                        <p className="text-xs text-on-surface-variant">
                          {lang === 'ru' ? 'Вместимость:' : 'Sig\'imi:'} {room.capacity} {lang === 'ru' ? 'мест' : 'o\'rin'}
                        </p>
                      </div>
                    </div>
                    <button
                      onClick={() => handleDeleteRoom(room.id)}
                      className="rounded-xl p-2 text-rose-500 hover:bg-rose-500/10 active:scale-95 transition-[transform,background-color,color,border-color,opacity]"
                    >
                      <Trash2 size={16} />
                    </button>
                  </div>

                  {activeGroups.length > 0 && (
                    <div className="mt-3.5 border-t border-outline-variant/30 pt-3">
                      <p className="text-[11px] font-semibold text-on-surface-variant mb-1.5">
                        {lang === 'ru' ? 'Занимаемые группы:' : 'Ushbu xonadagi guruhlar:'}
                      </p>
                      <div className="flex flex-wrap gap-1.5">
                        {activeGroups.map((g) => (
                          <span
                            key={g.id}
                            className="rounded-lg bg-surface-container px-2.5 py-1 text-[11px] font-medium text-on-surface"
                          >
                            {g.name} ({g.subject})
                          </span>
                        ))}
                      </div>
                    </div>
                  )}
                </div>
              )
            })}
          </div>
        )}
      </main>

      {/* Add Room Modal */}
      <Modal
        isOpen={addModalOpen}
        onClose={() => setAddModalOpen(false)}
        title={lang === 'ru' ? 'Новый кабинет' : 'Yangi auditoriya / xona'}
      >
        <div className="space-y-4">
          <div>
            <label className="mb-1.5 block text-xs font-bold text-on-surface-variant">
              {lang === 'ru' ? 'Название кабинета' : 'Xona nomi'}
            </label>
            <input
              className="m3-input"
              value={roomName}
              onChange={(e) => setRoomName(e.target.value)}
              placeholder={lang === 'ru' ? 'Например: Кабинет 1 (Физика)' : 'Masalan: 1-xona (Ingliz tili)'}
              autoFocus
            />
          </div>

          <div>
            <label className="mb-1.5 block text-xs font-bold text-on-surface-variant">
              {lang === 'ru' ? 'Вместимость (человек)' : 'Sig\'imi (o\'quvchi soni)'}
            </label>
            <input
              type="number"
              className="m3-input"
              value={roomCapacity}
              onChange={(e) => setRoomCapacity(e.target.value)}
            />
          </div>

          <button
            onClick={handleCreateRoom}
            className="w-full rounded-2xl bg-brand py-3.5 text-xs font-bold text-on-brand shadow-sm active:scale-95 transition-[transform,background-color,color,border-color,opacity]"
          >
            {lang === 'ru' ? 'Создать кабинет' : 'Xonani saqlash'}
          </button>
        </div>
      </Modal>

      <BottomNav role="admin" />
    </div>
  )
}
