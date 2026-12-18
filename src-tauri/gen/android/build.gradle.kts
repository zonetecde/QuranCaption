import java.net.URI
import java.security.MessageDigest

buildscript {
    repositories {
        google()
        mavenCentral()
    }
    dependencies {
        classpath("com.android.tools.build:gradle:8.10.1")
        classpath("org.jetbrains.kotlin:kotlin-gradle-plugin:1.9.25")
    }
}

allprojects {
    repositories {
        google()
        mavenCentral()
    }
}

tasks.register("clean").configure {
    delete("build")
}

// Le téléchargement du code natif est réservé à Gradle. Sur l'appareil, seul Play le fournit.
val nativeOverride = providers.gradleProperty("qrttJniDir").orNull
val qrttHash = "fa809c339ece4653036a8f6f46355bbead5e3ba2b529a82e9de808027e505584"
val qrttRoot = nativeOverride?.let { file(it) } ?: layout.buildDirectory.dir("qrtt/$qrttHash").get().asFile
extra["qrttRoot"] = qrttRoot
tasks.register("prepareQrtt") {
    onlyIf { nativeOverride == null }
    if (nativeOverride == null) outputs.dir(qrttRoot)
    doLast {
        val name = "qrtt-${qrttHash.take(16)}-android-build.zip"
        val archive = temporaryDir.resolve(name)
        if (!gradle.startParameter.isOffline) {
            URI("https://github.com/zonetecde/QuranCaption/releases/download/quran-resources/$name")
                .toURL().openStream().use { input -> archive.outputStream().use { input.copyTo(it) } }
        }
        val digest = MessageDigest.getInstance("SHA-256").digest(archive.readBytes())
        check(digest.joinToString("") { "%02x".format(it) } == qrttHash) { "Invalid QRTT archive" }
        copy {
            from(zipTree(archive))
            include("*/libqrtt_vad.so")
            into(qrttRoot)
        }
    }
}
