package com.learningos.android.v2

import java.io.*
import java.util.UUID
import java.util.zip.ZipInputStream
import javax.net.ssl.HttpsURLConnection

internal val packIds = setOf("tts-joe", "pronunciation-en", "sensevoice-small-int8")

internal fun InputStream.copyBounded(output: OutputStream, limit: Long): Long {
    val data = ByteArray(32768)
    var total = 0L
    while (true) {
        val n = read(data)
        if (n < 0) return total
        total += n
        require(total <= limit)
        output.write(data, 0, n)
    }
}

internal fun extractPack(input: InputStream, root: File, limit: Long) {
    var remaining = limit
    var entries = 0
    ZipInputStream(input.buffered()).use { zip ->
        while (true) {
            val entry = zip.nextEntry ?: break
            val path = entry.name.removeSuffix("/")
            require(++entries <= 12000 && safePath(path) && path.length <= 512 && path.count { it == '/' } < 24)
            val target = File(root, path)
            require(target.canonicalFile.toPath().startsWith(root.canonicalFile.toPath()))
            if (entry.isDirectory) {
                require(zip.read() == -1)
                target.mkdirs()
            } else {
                target.parentFile!!.mkdirs()
                require(target.createNewFile())
                remaining -= target.outputStream().use { zip.copyBounded(it, remaining) }
            }
        }
    }
    require(remaining < limit)
}

// Reserve free space for the live recording. Do not ask Android to evict app caches.
internal fun storageBudget(dir: File) = android.os.StatFs(dir.path).availableBytes - (64L shl 20)

internal fun verifyDownload(input: InputStream, output: OutputStream, limit: Long, hash: String) {
    require(sha256(input, output, limit) == hash)
}

internal fun installPack(files: File, id: String, source: String, hash: String) {
    val url = endpoint(source)
    require(id in packIds && url.scheme == "https" && hash.matches(Regex("[a-f0-9]{64}")))
    val work = File(files, "install-${UUID.randomUUID()}").apply { check(mkdir()) }
    val archive = File(work, "download.zip")
    val staged = File(work, "unpacked")
    val target = File(files, "packs/$id")
    val backup = File(files, "previous-$id")
    try {
        val connection = url.toURL().openConnection() as HttpsURLConnection
        try {
            connection.instanceFollowRedirects = false
            connection.connectTimeout = 10000
            connection.readTimeout = 30000
            require(connection.responseCode == 200)
            connection.inputStream.use { src ->
                archive.outputStream().use { verifyDownload(src, it, minOf(512L shl 20, storageBudget(files)), hash) }
            }
        } finally { connection.disconnect() }
        staged.mkdir()
        extractPack(archive.inputStream(), staged, minOf(1024L shl 20, storageBudget(files)))
        if (id == "tts-joe") require(voiceFiles(staged) != null)
        target.parentFile!!.mkdirs()
        if (target.exists()) {
            check(!backup.exists() || backup.deleteRecursively())
            check(target.renameTo(backup))
        }
        if (!staged.renameTo(target)) {
            backup.renameTo(target)
            error("Pack installation failed")
        }
        backup.deleteRecursively()
    } finally { work.deleteRecursively() }
}

internal fun voiceFiles(dir: File): String? {
    if (File(dir, "tokens.txt").length() == 0L) return null
    return dir.listFiles()?.singleOrNull { it.extension == "onnx" && it.length() > 0 }?.name
}
