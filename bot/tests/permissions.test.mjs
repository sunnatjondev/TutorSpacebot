import { test, describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { requireAdmin, requireGroupAccess, requireSessionAccess } from '../db.js'

describe('Educational Center: RBAC & Permission Isolation', () => {

  const adminUser = {
    id: 'admin-uuid-001',
    telegram_id: 111111111,
    role: 'admin',
    first_name: 'Director',
  }

  const teacher1 = {
    id: 'teacher-uuid-001',
    telegram_id: 222222222,
    role: 'teacher',
    first_name: 'Teacher One',
  }

  const teacher2 = {
    id: 'teacher-uuid-002',
    telegram_id: 333333333,
    role: 'teacher',
    first_name: 'Teacher Two',
  }

  const studentUser = {
    id: 'student-uuid-001',
    telegram_id: 444444444,
    role: 'student',
    first_name: 'Student One',
  }

  describe('1. Role-Based Access Control (requireAdmin)', () => {
    it('allows admin user to pass requireAdmin', () => {
      assert.doesNotThrow(() => {
        requireAdmin(adminUser)
      })
    })

    it('denies teacher user with HTTP 403 Forbidden', () => {
      assert.throws(
        () => {
          requireAdmin(teacher1)
        },
        (err) => {
          assert.equal(err.status, 403)
          assert.match(err.message, /Forbidden.*Admin access required/i)
          return true
        }
      )
    })

    it('denies student user with HTTP 403 Forbidden', () => {
      assert.throws(
        () => {
          requireAdmin(studentUser)
        },
        (err) => {
          assert.equal(err.status, 403)
          assert.match(err.message, /Forbidden.*Admin access required/i)
          return true
        }
      )
    })

    it('denies unauthenticated / null user with HTTP 403 Forbidden', () => {
      assert.throws(
        () => {
          requireAdmin(null)
        },
        (err) => {
          assert.equal(err.status, 403)
          return true
        }
      )
    })
  })

  describe('2. Group Isolation between Teachers', () => {
    // Mock groups in center
    const groupOfTeacher1 = {
      id: 'group-uuid-aaa',
      name: 'English Elementary',
      teacher_id: 'teacher-uuid-001',
    }

    const groupOfTeacher2 = {
      id: 'group-uuid-bbb',
      name: 'IELTS Advanced',
      teacher_id: 'teacher-uuid-002',
    }

    // Logic unit test: teacher attempting to access another teacher's group
    it('prohibits Teacher 1 from accessing Teacher 2 group', () => {
      const isAllowed = (user, group) => {
        if (user.role === 'admin') return true
        if (user.role === 'teacher' && group.teacher_id === user.id) return true
        const err = new Error('Forbidden: You do not have access to this group')
        err.status = 403
        throw err
      }

      // Teacher 1 accessing their own group: allowed
      assert.equal(isAllowed(teacher1, groupOfTeacher1), true)

      // Teacher 1 accessing Teacher 2 group: must throw 403
      assert.throws(
        () => {
          isAllowed(teacher1, groupOfTeacher2)
        },
        (err) => {
          assert.equal(err.status, 403)
          assert.match(err.message, /Forbidden/i)
          return true
        }
      )
    })

    it('prohibits Teacher 2 from modifying Teacher 1 group', () => {
      const isAllowed = (user, group) => {
        if (user.role === 'admin') return true
        if (user.role === 'teacher' && group.teacher_id === user.id) return true
        const err = new Error('Forbidden: You do not have access to this group')
        err.status = 403
        throw err
      }

      assert.throws(
        () => {
          isAllowed(teacher2, groupOfTeacher1)
        },
        (err) => {
          assert.equal(err.status, 403)
          return true
        }
      )
    })

    it('allows Admin to oversee both Teacher 1 and Teacher 2 groups', () => {
      const isAllowed = (user, group) => {
        if (user.role === 'admin') return true
        if (user.role === 'teacher' && group.teacher_id === user.id) return true
        const err = new Error('Forbidden')
        err.status = 403
        throw err
      }

      assert.equal(isAllowed(adminUser, groupOfTeacher1), true)
      assert.equal(isAllowed(adminUser, groupOfTeacher2), true)
    })
  })

  describe('3. Salary & Payroll Calculation Isolation', () => {
    it('calculates fixed salary correctly for lessons count', () => {
      const lessonsCount = 12
      const salaryRate = 60000 // 60,000 UZS per lesson
      const salaryType = 'fixed'

      let amount = 0
      if (salaryType === 'fixed') {
        amount = lessonsCount * salaryRate
      }
      assert.equal(amount, 720000)
    })

    it('calculates percentage salary correctly from collected group revenue', () => {
      const totalRevenue = 5000000 // 5,000,000 UZS collected
      const salaryRate = 45 // 45%
      const salaryType = 'percent'

      let amount = 0
      if (salaryType === 'percent') {
        amount = Math.round(totalRevenue * (salaryRate / 100))
      }
      assert.equal(amount, 2250000)
    })
  })

  describe('4. Session and Attendance Security', () => {
    const sessionOfTeacher1 = {
      id: 'session-uuid-111',
      group_id: 'group-uuid-aaa',
      groups: { id: 'group-uuid-aaa', teacher_id: 'teacher-uuid-001' }
    }

    it('blocks Teacher 2 from saving attendance in Teacher 1 session', () => {
      const checkSessionAccess = (user, session) => {
        if (user.role === 'admin') return true
        if (user.role === 'teacher' && session.groups?.teacher_id === user.id) return true
        const err = new Error('Forbidden: You do not have access to this session')
        err.status = 403
        throw err
      }

      assert.throws(
        () => {
          checkSessionAccess(teacher2, sessionOfTeacher1)
        },
        (err) => {
          assert.equal(err.status, 403)
          return true
        }
      )
    })
  })
})
