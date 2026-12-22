function notImplemented(method: string, ...args: unknown[]): never {
  throw new Error(`${method}(${args.length} args) is not implemented`)
}

export abstract class Repository {
  getAll(page: number, limit: number): Promise<unknown> { return notImplemented('getAll', page, limit) }
  getById(id: unknown): Promise<unknown> { return notImplemented('getById', id) }
  insert(data: unknown): Promise<unknown> { return notImplemented('insert', data) }
  update(id: unknown, data: unknown): Promise<unknown> { return notImplemented('update', id, data) }
  del(id: unknown): Promise<unknown> { return notImplemented('del', id) }
}
