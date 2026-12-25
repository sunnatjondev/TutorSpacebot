import { Card } from './Card.jsx'

export function TeacherDashboardSkeleton() {
  return (
    <div className="space-y-4" aria-busy="true" aria-label="Loading">
      {/* Hero summary skeleton */}
      <Card expressive className="space-y-4 min-h-[12.5rem]">
        <div className="flex justify-between items-center">
          <div className="m3-skeleton h-4 w-32" />
          <div className="m3-skeleton h-6 w-20 rounded-full" />
        </div>
        <div className="m3-skeleton h-9 w-48 max-w-full" />
        <div className="m3-skeleton h-16 w-full rounded-lg" />
        <div className="m3-skeleton h-12 w-full rounded-full" />
      </Card>

      {/* Today's sessions skeleton */}
      <Card className="space-y-3 min-h-[10.5rem]">
        <div className="flex justify-between items-center">
          <div className="m3-skeleton h-4 w-24" />
          <div className="m3-skeleton h-4 w-20" />
        </div>
        <div className="m3-skeleton h-14 w-full rounded-lg" />
        <div className="m3-skeleton h-14 w-full rounded-lg" />
      </Card>

      {/* Debtors / Groups skeleton */}
      <Card className="space-y-3 min-h-[9rem]">
        <div className="m3-skeleton h-4 w-32" />
        <div className="m3-skeleton h-12 w-full rounded-lg" />
        <div className="m3-skeleton h-12 w-full rounded-lg" />
      </Card>
    </div>
  )
}
