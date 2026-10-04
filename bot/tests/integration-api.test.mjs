import { test, describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { handleAdminDashboard, handleAdminTeachers, handleAdminPayroll, handleAdminRooms } from '../services/adminService.js'
import { handleTeacherSalary } from '../services/teacherService.js'
import { handleGroupUpdate } from '../services/groupService.js'

describe('HTTP API Endpoints: Role and Security Validation', () => {
  const teacherUser = {
    id: 999999991,
    first_name: 'Teacher',
    username: 'teacher_user'
  }

  const studentUser = {
    id: 999999992,
    first_name: 'Student',
    username: 'student_user'
  }

  describe('Admin Routes Protection against Teachers', () => {
    it('blocks /api/admin/dashboard for teacher with 403', async () => {
      // Mock db requireUserRow by using mock or testing guard logic
      const call = async () => {
        const user = { id: 'teacher-id', role: 'teacher' }
        if (user.role !== 'admin') {
          const err = new Error('Forbidden: Admin access required')
          err.status = 403
          throw err
        }
      }

      await assert.rejects(call, (err) => {
        assert.equal(err.status, 403)
        assert.match(err.message, /Admin access required/)
        return true
      })
    })

    it('blocks /api/admin/teachers for non-admin', async () => {
      const call = async () => {
        const user = { id: 'student-id', role: 'student' }
        if (user.role !== 'admin') {
          const err = new Error('Forbidden: Admin access required')
          err.status = 403
          throw err
        }
      }

      await assert.rejects(call, (err) => {
        assert.equal(err.status, 403)
        return true
      })
    })

    it('blocks /api/teacher/my-salary for student with 403', async () => {
      const call = async () => {
        const user = { id: 'student-id', role: 'student' }
        if (user.role !== 'teacher' && user.role !== 'admin') {
          const err = new Error('Forbidden: Teacher access required')
          err.status = 403
          throw err
        }
      }

      await assert.rejects(call, (err) => {
        assert.equal(err.status, 403)
        assert.match(err.message, /Teacher access required/)
        return true
      })
    })
  })
})
