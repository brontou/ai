import fs from 'fs'
import path from 'path'
import { PrismaClient } from '@prisma/client'

function isWritableFile(filePath: string): boolean {
  try {
    const dir = path.dirname(filePath)
    if (!fs.existsSync(dir)) {
      fs.mkdirSync(dir, { recursive: true })
    }
    fs.accessSync(dir, fs.constants.W_OK)
    if (fs.existsSync(filePath)) {
      fs.accessSync(filePath, fs.constants.R_OK | fs.constants.W_OK)
    }
    return true
  } catch {
    return false
  }
}

function findBundledDbPath(): string {
  const candidates = [
    path.join(process.cwd(), 'db', 'custom.db'),
    path.join(process.cwd(), '..', 'db', 'custom.db'),
    '/app/db/custom.db',
    '/app/applet/db/custom.db',
  ]
  for (const candidate of candidates) {
    if (fs.existsSync(candidate)) {
      return candidate
    }
  }
  return path.join(process.cwd(), 'db', 'custom.db')
}

function resolveDatabaseUrl(): string {
  const envUrl = process.env.DATABASE_URL?.trim()
  if (envUrl) {
    // Handle relative file: URLs cleanly when running from .next/standalone
    if (envUrl.startsWith('file:')) {
      const rawPath = envUrl.slice('file:'.length)
      if (!path.isAbsolute(rawPath)) {
        const fromPrisma = path.resolve(process.cwd(), 'prisma', rawPath)
        const fromCwd = path.resolve(process.cwd(), rawPath)
        const chosen = fs.existsSync(fromPrisma)
          ? fromPrisma
          : fs.existsSync(fromCwd)
            ? fromCwd
            : findBundledDbPath()
        if (fs.existsSync(chosen) && !isWritableFile(chosen)) {
          const tmpDb = path.join('/tmp', 'gta6-studio', 'custom.db')
          fs.mkdirSync(path.dirname(tmpDb), { recursive: true })
          if (!fs.existsSync(tmpDb)) {
            fs.copyFileSync(chosen, tmpDb)
          }
          return `file:${tmpDb}`
        }
        return `file:${chosen}`
      }
    }
    return envUrl
  }

  // Fallback for published Cloud Run / standalone builds where .env is omitted
  const dbPath = findBundledDbPath()
  if (isWritableFile(dbPath)) {
    return `file:${dbPath}`
  }

  const tmpDb = path.join('/tmp', 'gta6-studio', 'custom.db')
  fs.mkdirSync(path.dirname(tmpDb), { recursive: true })
  if (!fs.existsSync(tmpDb) && fs.existsSync(dbPath)) {
    fs.copyFileSync(dbPath, tmpDb)
  }
  return `file:${tmpDb}`
}

const resolvedDatabaseUrl = resolveDatabaseUrl()
if (!process.env.DATABASE_URL) {
  process.env.DATABASE_URL = resolvedDatabaseUrl
}

const globalForPrisma = globalThis as unknown as {
  prisma: PrismaClient | undefined
}

export const db =
  globalForPrisma.prisma ??
  new PrismaClient({
    datasources: {
      db: {
        url: resolvedDatabaseUrl,
      },
    },
    log: process.env.PRISMA_LOG_QUERIES === '1' ? ['query', 'error'] : ['error'],
  })

if (process.env.NODE_ENV !== 'production') globalForPrisma.prisma = db