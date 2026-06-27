import { access, readFile, writeFile } from 'node:fs/promises'
import { constants } from 'node:fs'
import path from 'node:path'
import { createRequire } from 'node:module'
import { spawn } from 'node:child_process'

const require = createRequire(import.meta.url)

async function pathExists(targetPath) {
  try {
    await access(targetPath, constants.F_OK)
    return true
  } catch {
    return false
  }
}

async function readTrimmed(targetPath) {
  const value = await readFile(targetPath, 'utf8')
  return value.trim()
}

async function resolveElectronInstall() {
  let electronPackagePath

  try {
    electronPackagePath = require.resolve('electron/package.json')
  } catch {
    throw new Error(
      'The "electron" package is not installed. Run "npm install" before starting the app.'
    )
  }

  const electronDir = path.dirname(electronPackagePath)
  const pathFile = path.join(electronDir, 'path.txt')

  if (!(await pathExists(pathFile))) {
    return { electronDir, pathFile, executablePath: null }
  }

  const relativeExecutablePath = await readTrimmed(pathFile)
  if (!relativeExecutablePath) {
    return { electronDir, pathFile, executablePath: null }
  }

  const executablePath = path.join(electronDir, 'dist', relativeExecutablePath)
  return { electronDir, pathFile, executablePath }
}

function getDefaultExecutableCandidates() {
  switch (process.platform) {
    case 'darwin':
      return ['Electron.app/Contents/MacOS/Electron']
    case 'win32':
      return ['electron.exe']
    default:
      return ['electron']
  }
}

async function restorePathFileFromExistingBinary() {
  const { electronDir, pathFile } = await resolveElectronInstall()

  for (const relativeExecutablePath of getDefaultExecutableCandidates()) {
    const executablePath = path.join(electronDir, 'dist', relativeExecutablePath)
    if (await pathExists(executablePath)) {
      await writeFile(pathFile, `${relativeExecutablePath}\n`, 'utf8')
      return true
    }
  }

  return false
}

async function hasWorkingElectronBinary() {
  const { executablePath } = await resolveElectronInstall()
  return executablePath ? pathExists(executablePath) : false
}

async function runElectronInstaller() {
  const { electronDir } = await resolveElectronInstall()
  const installScriptPath = path.join(electronDir, 'install.js')

  await new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [installScriptPath], {
      cwd: electronDir,
      stdio: 'inherit',
      env: process.env,
    })

    child.on('error', reject)
    child.on('exit', (code) => {
      if (code === 0) {
        resolve()
        return
      }

      reject(new Error(`Electron installer exited with code ${code ?? 'unknown'}`))
    })
  })
}

async function main() {
  if (await hasWorkingElectronBinary()) {
    return
  }

  if (await restorePathFileFromExistingBinary()) {
    if (await hasWorkingElectronBinary()) {
      return
    }
  }

  console.warn(
    '[frameup] Electron binary is missing. Re-running Electron\'s installer to repair the local setup...'
  )

  await runElectronInstaller()

  if (!(await hasWorkingElectronBinary())) {
    throw new Error(
      'Electron is installed, but its binary is still missing after repair. Try deleting "node_modules/electron" and running "npm install" again.'
    )
  }
}

main().catch((error) => {
  console.error(`[frameup] ${error.message}`)
  process.exit(1)
})
