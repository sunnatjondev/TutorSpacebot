function getValue(row, path) {
  return path.split('.').reduce((acc, part) => (acc == null ? undefined : acc[part]), row)
}

function matchesOrClause(row, clause) {
  return clause.split(',').some((part) => {
    const trimmed = part.trim()
    const match = trimmed.match(/^([a-zA-Z0-9_.]+)\.(eq|is)\.(.+)$/)
    if (!match) return false
    const [, field, op, rawVal] = match
    const actual = getValue(row, field)
    if (op === 'is') {
      return rawVal === 'null' ? actual == null : String(actual) === rawVal
    }
    return String(actual) === rawVal
  })
}

function enrichRow(table, row, tables, selectStr) {
  const copy = structuredClone(row)
  if (table === 'group_members' && selectStr.includes('group:groups')) {
    const grp = (tables.groups || []).find((g) => g.id === row.group_id) || null
    if (!grp && selectStr.includes('groups!inner')) return null
    copy.group = grp ? structuredClone(grp) : null
  }
  if (table === 'payments' && selectStr.includes('group:groups')) {
    const grp = (tables.groups || []).find((g) => g.id === row.group_id) || null
    copy.group = grp ? structuredClone(grp) : null
  }
  if (table === 'payments' && selectStr.includes('student:users')) {
    const student = (tables.users || []).find((u) => u.id === row.student_id) || null
    copy.student = student ? structuredClone(student) : null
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
  if (table === 'parent_relations' && selectStr.includes('parent:users')) {
    const parent = (tables.users || []).find((u) => u.id === row.parent_id) || null
    copy.parent = parent ? structuredClone(parent) : null
  }
  if (table === 'subscriptions' && selectStr.includes('plan:subscription_plans')) {
    const plan = (tables.subscription_plans || []).find((p) => p.id === row.plan_id) || null
    copy.plan = plan ? structuredClone(plan) : null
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

  function ensureTable(name) {
    if (!tables[name]) tables[name] = []
    return tables[name]
  }

  function makeBuilder(table) {
    const state = {
      table,
      op: 'select',
      selectStr: '*',
      selectOpts: {},
      payload: null,
      conflictCols: null,
      filters: [],
      filterLog: [],
      limitCount: null,
      orderSpec: null,
    }

    function applyFilters(rows) {
      return rows.filter((row) => state.filters.every((fn) => fn(row)))
    }

    function execute() {
      const store = ensureTable(table)
      queries.push({
        table,
        op: state.op,
        filters: [...state.filterLog],
        payload: state.payload ? structuredClone(state.payload) : null,
      })

      if (state.op === 'insert') {
        const rows = Array.isArray(state.payload) ? state.payload : [state.payload]
        const inserted = rows.map((r) => {
          const item = { id: r.id || `id-${table}-${store.length + 1}`, ...structuredClone(r) }
          store.push(item)
          return item
        })
        return { data: Array.isArray(state.payload) ? inserted : inserted[0], error: null }
      }

      if (state.op === 'upsert') {
        const rows = Array.isArray(state.payload) ? state.payload : [state.payload]
        const keys = state.conflictCols ? state.conflictCols.split(',').map((k) => k.trim()) : ['id']
        const saved = rows.map((r) => {
          const existingIdx = store.findIndex((row) => keys.every((k) => row[k] === r[k]))
          if (existingIdx >= 0) {
            store[existingIdx] = { ...store[existingIdx], ...structuredClone(r) }
            return store[existingIdx]
          }
          const created = { id: r.id || `id-${table}-${store.length + 1}`, ...structuredClone(r) }
          store.push(created)
          return created
        })
        return { data: Array.isArray(state.payload) ? saved : saved[0], error: null }
      }

      if (state.op === 'update') {
        const matched = applyFilters(store)
        const updated = matched.map((row) => {
          Object.assign(row, structuredClone(state.payload))
          return structuredClone(row)
        })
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

      if (state.orderSpec) {
        const { col, ascending } = state.orderSpec
        rows.sort((a, b) => {
          if (a[col] === b[col]) return 0
          return (a[col] > b[col] ? 1 : -1) * (ascending ? 1 : -1)
        })
      }

      if (state.limitCount != null) {
        rows = rows.slice(0, state.limitCount)
      }

      if (state.selectOpts?.count === 'exact' && state.selectOpts?.head) {
        return { data: null, count: rows.length, error: null }
      }

      return { data: rows, count: rows.length, error: null }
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
      maybeSingle() {
        const res = execute()
        if (res.error) return Promise.resolve(res)
        const item = Array.isArray(res.data) ? (res.data[0] || null) : (res.data || null)
        return Promise.resolve({ data: item, error: null })
      },
      single() {
        const res = execute()
        if (res.error) return Promise.resolve(res)
        const item = Array.isArray(res.data) ? res.data[0] : res.data
        if (!item) return Promise.resolve({ data: null, error: { message: 'Row not found' } })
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
