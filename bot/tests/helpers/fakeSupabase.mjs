const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

const UNIQUE_CONSTRAINTS = {
  payments: [['student_id', 'group_id', 'period_month', 'period_year']],
  salary_payouts: [['center_id', 'teacher_id', 'period_month', 'period_year']],
  subscriptions: [['center_id']],
  billing_transactions: [['reference_code']],
  bot_notification_events: [['event_type', 'entity_id', 'recipient_telegram_id']],
  referrals: [['referrer_id', 'referred_id']],
  group_members: [['group_id', 'student_id']],
  attendance: [['session_id', 'student_id']],
  homework_submissions: [['homework_id', 'student_id']],
  users: [['telegram_id']],
  parent_relations: [['parent_id', 'student_id', 'center_id']],
}

const BIGINT_COLUMNS = {
  bot_notification_events: ['recipient_telegram_id'],
  users: ['telegram_id'],
}

function getValue(row, path) {
  return path.split('.').reduce((acc, part) => (acc == null ? undefined : acc[part]), row)
}

function matchesOrClause(row, clause) {
  return clause.split(',').some((part) => {
    const trimmed = part.trim()
    const match = trimmed.match(/^([a-zA-Z0-9_.]+)\.(eq|is|gte|lte|gt|lt)\.(.+)$/)
    if (!match) return false
    const [, field, op, rawVal] = match
    const actual = getValue(row, field)
    if (op === 'is') {
      return rawVal === 'null' ? actual == null : String(actual) === rawVal
    }
    if (op === 'gte') return Number(actual) >= Number(rawVal)
    if (op === 'lte') return Number(actual) <= Number(rawVal)
    if (op === 'gt') return Number(actual) > Number(rawVal)
    if (op === 'lt') return Number(actual) < Number(rawVal)
    return String(actual) === rawVal
  })
}

function checkBigIntColumns(table, row) {
  const cols = BIGINT_COLUMNS[table] || []
  for (const col of cols) {
    const val = row[col]
    if (val === undefined || val === null) continue
    if (typeof val === 'string' && UUID_RE.test(val)) {
      return { code: '22P02', message: `invalid input syntax for type bigint: "${val}"` }
    }
    const num = Number(val)
    if (!Number.isInteger(num)) {
      return { code: '22P02', message: `invalid input syntax for type bigint: "${val}"` }
    }
  }
  return null
}

function checkUniqueConstraints(table, store, candidate, ignoreId = null) {
  const constraints = UNIQUE_CONSTRAINTS[table] || []
  for (const cols of constraints) {
    if (cols.some((c) => candidate[c] === undefined || candidate[c] === null)) continue
    const conflict = store.find((existing) => {
      if (ignoreId !== null && existing.id === ignoreId) return false
      return cols.every((c) => String(existing[c]) === String(candidate[c]))
    })
    if (conflict) {
      return {
        code: '23505',
        message: `duplicate key value violates unique constraint on ${table}(${cols.join(', ')})`,
      }
    }
  }
  return null
}

function enrichRow(table, row, tables, selectStr) {
  const copy = structuredClone(row)
  if (table === 'group_members' && selectStr.includes('group:groups')) {
    const grp = (tables.groups || []).find((g) => g.id === row.group_id) || null
    if (!grp && selectStr.includes('groups!inner')) return null
    copy.group = grp ? structuredClone(grp) : null
  }
  if (table === 'group_members' && selectStr.includes('student:users')) {
    const student = (tables.users || []).find((u) => u.id === row.student_id) || null
    copy.student = student ? structuredClone(student) : null
  }
  if (table === 'payments' && selectStr.includes('group:groups')) {
    const grp = (tables.groups || []).find((g) => g.id === row.group_id) || null
    copy.group = grp ? structuredClone(grp) : null
  }
  if (table === 'payments' && selectStr.includes('student:users')) {
    const student = (tables.users || []).find((u) => u.id === row.student_id) || null
    copy.student = student ? structuredClone(student) : null
  }
  if (table === 'payments' && selectStr.includes('teacher:users')) {
    const teacher = (tables.users || []).find((u) => u.id === row.teacher_id) || null
    copy.teacher = teacher ? structuredClone(teacher) : null
  }
  if (table === 'groups' && selectStr.includes('group_members')) {
    const members = (tables.group_members || []).filter((m) => m.group_id === row.id)
    if (selectStr.includes('group_members(count)')) {
      copy.group_members = [{ count: members.length }]
    } else if (selectStr.includes('student:users')) {
      copy.group_members = members.map((m) => ({
        ...structuredClone(m),
        student: structuredClone((tables.users || []).find((u) => u.id === m.student_id) || null),
      }))
    } else {
      copy.group_members = members.map((m) => structuredClone(m))
    }
  }
  if (table === 'groups' && selectStr.includes('teacher:users')) {
    const teacher = (tables.users || []).find((u) => u.id === row.teacher_id) || null
    copy.teacher = teacher ? structuredClone(teacher) : null
  }
  if (table === 'sessions' && (selectStr.includes('groups(') || selectStr.includes('group:groups'))) {
    const grp = (tables.groups || []).find((g) => g.id === row.group_id) || null
    const enrichedGrp = grp ? structuredClone(grp) : null
    if (enrichedGrp && selectStr.includes('teacher:users')) {
      enrichedGrp.teacher = structuredClone((tables.users || []).find((u) => u.id === grp.teacher_id) || null)
    }
    if (enrichedGrp && selectStr.includes('group_members(count)')) {
      enrichedGrp.group_members = [{ count: (tables.group_members || []).filter((m) => m.group_id === grp.id).length }]
    }
    if (selectStr.includes('group:groups')) copy.group = enrichedGrp
    if (selectStr.includes('groups(')) copy.groups = enrichedGrp
  }
  if (table === 'sessions' && selectStr.includes('attendance(')) {
    const att = (tables.attendance || []).filter((a) => a.session_id === row.id)
    copy.attendance = att.map((a) => {
      const aCopy = structuredClone(a)
      if (selectStr.includes('student:users')) {
        aCopy.student = structuredClone((tables.users || []).find((u) => u.id === a.student_id) || null)
      }
      return aCopy
    })
  }
  if (table === 'attendance' && selectStr.includes('student:users')) {
    const student = (tables.users || []).find((u) => u.id === row.student_id) || null
    copy.student = student ? structuredClone(student) : null
  }
  if (table === 'homework' && selectStr.includes('groups(')) {
    const grp = (tables.groups || []).find((g) => g.id === row.group_id) || null
    copy.groups = grp ? structuredClone(grp) : null
  }
  if (table === 'homework_submissions' && selectStr.includes('homework')) {
    const hw = (tables.homework || []).find((h) => h.id === row.homework_id) || null
    const hwCopy = hw ? structuredClone(hw) : null
    if (hwCopy && selectStr.includes('group:groups')) {
      const grp = (tables.groups || []).find((g) => g.id === hw.group_id) || null
      hwCopy.group = grp ? structuredClone(grp) : null
    }
    copy.homework = hwCopy
  }
  if (table === 'parent_relations' && selectStr.includes('parent:users')) {
    const parent = (tables.users || []).find((u) => u.id === row.parent_id) || null
    copy.parent = parent ? structuredClone(parent) : null
  }
  if (table === 'parent_relations' && selectStr.includes('student:users')) {
    const student = (tables.users || []).find((u) => u.id === row.student_id) || null
    copy.student = student ? structuredClone(student) : null
  }
  if (table === 'subscriptions' && selectStr.includes('plan:subscription_plans')) {
    const plan = (tables.subscription_plans || []).find((p) => p.id === row.plan_id) || null
    copy.plan = plan ? structuredClone(plan) : null
  }
  if (table === 'subscriptions' && selectStr.includes('center:centers')) {
    const center = (tables.centers || []).find((c) => c.id === row.center_id) || null
    const centerCopy = center ? structuredClone(center) : null
    if (centerCopy && selectStr.includes('owner:users')) {
      centerCopy.owner = structuredClone((tables.users || []).find((u) => u.id === center.owner_id) || null)
    }
    copy.center = centerCopy
  }
  if (table === 'subscriptions' && selectStr.includes('teacher:users')) {
    const teacher = (tables.users || []).find((u) => u.id === row.teacher_id) || null
    copy.teacher = teacher ? structuredClone(teacher) : null
  }
  if (table === 'billing_transactions' && selectStr.includes('plan:subscription_plans')) {
    const plan = (tables.subscription_plans || []).find((p) => p.id === row.plan_id) || null
    copy.plan = plan ? structuredClone(plan) : null
  }
  if (table === 'billing_transactions' && selectStr.includes('payer:users')) {
    const payer = (tables.users || []).find((u) => u.id === row.requested_by) || null
    copy.payer = payer ? structuredClone(payer) : null
  }
  return copy
}

export function createFakeSupabase(initialTables = {}, rpcHandlers = {}) {
  const tables = {}
  for (const [name, rows] of Object.entries(initialTables)) {
    tables[name] = rows.map((r) => structuredClone(r))
  }

  const queries = []
  const rpcs = []
  const errorRules = []

  function ensureTable(name) {
    if (!tables[name]) tables[name] = []
    return tables[name]
  }

  function injectError(matcher, error) {
    errorRules.push({ matcher, error, used: false, once: false })
  }

  function injectErrorOnce(matcher, error) {
    errorRules.push({ matcher, error, used: false, once: true })
  }

  function matchInjectedError(queryInfo) {
    for (const rule of errorRules) {
      if (rule.once && rule.used) continue
      const matched = typeof rule.matcher === 'function'
        ? rule.matcher(queryInfo)
        : (rule.matcher.table === queryInfo.table && (!rule.matcher.op || rule.matcher.op === queryInfo.op))
      if (matched) {
        if (rule.once) rule.used = true
        return rule.error
      }
    }
    return null
  }

  function makeBuilder(table) {
    const state = {
      table,
      op: 'select',
      selectStr: '*',
      selectOpts: {},
      payload: null,
      conflictCols: null,
      ignoreDuplicates: false,
      filters: [],
      filterLog: [],
      limitCount: null,
      rangeSpec: null,
      orderSpec: null,
    }

    function applyFilters(rows) {
      return rows.filter((row) => state.filters.every((fn) => fn(row)))
    }

    function execute() {
      const store = ensureTable(table)
      const queryInfo = {
        table,
        op: state.op,
        filters: [...state.filterLog],
        payload: state.payload ? structuredClone(state.payload) : null,
      }
      queries.push(queryInfo)

      const injected = matchInjectedError(queryInfo)
      if (injected) {
        return { data: null, count: null, error: injected }
      }

      if (state.op === 'insert') {
        const rows = Array.isArray(state.payload) ? state.payload : [state.payload]
        const inserted = []
        for (const r of rows) {
          const bigIntErr = checkBigIntColumns(table, r)
          if (bigIntErr) return { data: null, error: bigIntErr }
          const uniqErr = checkUniqueConstraints(table, store, r)
          if (uniqErr) return { data: null, error: uniqErr }
          const item = { id: r.id || `id-${table}-${store.length + 1}`, ...structuredClone(r) }
          store.push(item)
          inserted.push(enrichRow(table, item, tables, state.selectStr))
        }
        return { data: Array.isArray(state.payload) ? inserted : inserted[0], error: null }
      }

      if (state.op === 'upsert') {
        const rows = Array.isArray(state.payload) ? state.payload : [state.payload]
        const keys = state.conflictCols ? state.conflictCols.split(',').map((k) => k.trim()) : ['id']
        const saved = []
        for (const r of rows) {
          const bigIntErr = checkBigIntColumns(table, r)
          if (bigIntErr) return { data: null, error: bigIntErr }
          const existingIdx = store.findIndex((row) => keys.every((k) => String(row[k]) === String(r[k])))
          if (existingIdx >= 0) {
            if (state.ignoreDuplicates) {
              saved.push(enrichRow(table, store[existingIdx], tables, state.selectStr))
              continue
            }
            const merged = { ...store[existingIdx], ...structuredClone(r) }
            const uniqErr = checkUniqueConstraints(table, store, merged, store[existingIdx].id)
            if (uniqErr) return { data: null, error: uniqErr }
            store[existingIdx] = merged
            saved.push(enrichRow(table, store[existingIdx], tables, state.selectStr))
          } else {
            const uniqErr = checkUniqueConstraints(table, store, r)
            if (uniqErr) return { data: null, error: uniqErr }
            const created = { id: r.id || `id-${table}-${store.length + 1}`, ...structuredClone(r) }
            store.push(created)
            saved.push(enrichRow(table, created, tables, state.selectStr))
          }
        }
        return { data: Array.isArray(state.payload) ? saved : saved[0], error: null }
      }

      if (state.op === 'update') {
        const matched = applyFilters(store)
        const updated = []
        for (const row of matched) {
          const candidate = { ...row, ...structuredClone(state.payload) }
          const bigIntErr = checkBigIntColumns(table, candidate)
          if (bigIntErr) return { data: null, error: bigIntErr }
          const uniqErr = checkUniqueConstraints(table, store, candidate, row.id)
          if (uniqErr) return { data: null, error: uniqErr }
        }
        for (const row of matched) {
          Object.assign(row, structuredClone(state.payload))
          updated.push(enrichRow(table, row, tables, state.selectStr))
        }
        return { data: updated, error: null }
      }

      if (state.op === 'delete') {
        const matched = applyFilters(store)
        tables[table] = store.filter((row) => !matched.includes(row))
        return { data: matched, error: null }
      }

      let rows = applyFilters(store)
        .map((row) => enrichRow(table, row, tables, state.selectStr))
        .filter((row) => row !== null)

      const totalCount = rows.length

      if (state.orderSpec) {
        const { col, ascending } = state.orderSpec
        rows.sort((a, b) => {
          if (a[col] === b[col]) return 0
          if (a[col] == null) return ascending ? 1 : -1
          if (b[col] == null) return ascending ? -1 : 1
          return (a[col] > b[col] ? 1 : -1) * (ascending ? 1 : -1)
        })
      }

      if (state.rangeSpec) {
        rows = rows.slice(state.rangeSpec.from, state.rangeSpec.to + 1)
      }

      if (state.limitCount != null) {
        rows = rows.slice(0, state.limitCount)
      }

      if (state.selectOpts?.count === 'exact' && state.selectOpts?.head) {
        return { data: null, count: totalCount, error: null }
      }

      return { data: rows, count: totalCount, error: null }
    }

    const builder = {
      select(cols = '*', opts = {}) {
        state.selectStr = cols
        state.selectOpts = opts
        return builder
      },
      insert(payload) {
        state.op = 'insert'
        state.payload = payload
        return builder
      },
      update(payload) {
        state.op = 'update'
        state.payload = payload
        return builder
      },
      upsert(payload, opts = {}) {
        state.op = 'upsert'
        state.payload = payload
        state.conflictCols = opts.onConflict || null
        state.ignoreDuplicates = Boolean(opts.ignoreDuplicates)
        return builder
      },
      delete() {
        state.op = 'delete'
        return builder
      },
      eq(col, val) {
        state.filterLog.push({ op: 'eq', col, val })
        state.filters.push((row) => getValue(row, col) === val)
        return builder
      },
      neq(col, val) {
        state.filterLog.push({ op: 'neq', col, val })
        state.filters.push((row) => getValue(row, col) !== val)
        return builder
      },
      in(col, vals) {
        state.filterLog.push({ op: 'in', col, val: vals })
        state.filters.push((row) => vals.includes(getValue(row, col)))
        return builder
      },
      gte(col, val) {
        state.filterLog.push({ op: 'gte', col, val })
        state.filters.push((row) => getValue(row, col) >= val)
        return builder
      },
      lte(col, val) {
        state.filterLog.push({ op: 'lte', col, val })
        state.filters.push((row) => getValue(row, col) <= val)
        return builder
      },
      gt(col, val) {
        state.filterLog.push({ op: 'gt', col, val })
        state.filters.push((row) => getValue(row, col) > val)
        return builder
      },
      lt(col, val) {
        state.filterLog.push({ op: 'lt', col, val })
        state.filters.push((row) => getValue(row, col) < val)
        return builder
      },
      is(col, val) {
        state.filterLog.push({ op: 'is', col, val })
        state.filters.push((row) => (val === null ? getValue(row, col) == null : getValue(row, col) === val))
        return builder
      },
      not(col, op, val) {
        state.filterLog.push({ op: `not.${op}`, col, val })
        if (op === 'is' && val === null) {
          state.filters.push((row) => getValue(row, col) != null)
        } else {
          state.filters.push((row) => getValue(row, col) !== val)
        }
        return builder
      },
      or(clause) {
        state.filterLog.push({ op: 'or', clause })
        state.filters.push((row) => matchesOrClause(row, clause))
        return builder
      },
      order(col, opts = {}) {
        state.orderSpec = { col, ascending: opts.ascending !== false }
        return builder
      },
      limit(count) {
        state.limitCount = count
        return builder
      },
      range(from, to) {
        state.rangeSpec = { from, to }
        return builder
      },
      maybeSingle() {
        const res = execute()
        if (res.error) return Promise.resolve(res)
        if (Array.isArray(res.data) && res.data.length > 1) {
          return Promise.resolve({
            data: null,
            error: {
              code: 'PGRST116',
              message: `JSON object requested, multiple (or no) rows returned (${res.data.length} rows)`,
            },
          })
        }
        const item = Array.isArray(res.data) ? (res.data[0] || null) : (res.data || null)
        return Promise.resolve({ data: item, error: null })
      },
      single() {
        const res = execute()
        if (res.error) return Promise.resolve(res)
        if (Array.isArray(res.data) && res.data.length !== 1) {
          return Promise.resolve({
            data: null,
            error: {
              code: 'PGRST116',
              message: `JSON object requested, multiple (or no) rows returned (${res.data.length} rows)`,
            },
          })
        }
        const item = Array.isArray(res.data) ? res.data[0] : res.data
        if (!item) return Promise.resolve({ data: null, error: { code: 'PGRST116', message: 'Row not found' } })
        return Promise.resolve({ data: item, error: null })
      },
      then(resolve, reject) {
        return Promise.resolve(execute()).then(resolve, reject)
      },
    }

    return builder
  }

  return {
    tables,
    queries,
    rpcs,
    injectError,
    injectErrorOnce,
    from(table) {
      return makeBuilder(table)
    },
    async rpc(fnName, params) {
      rpcs.push({ fnName, params: structuredClone(params) })
      const handler = rpcHandlers[fnName]
      if (!handler) {
        return { data: null, error: { message: `RPC ${fnName} not mocked` } }
      }
      return handler(params, tables)
    },
  }
}

