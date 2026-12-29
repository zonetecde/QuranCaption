import java.net.URI
import java.security.MessageDigest

buildscript {
    repositories {
        google()
        mavenCentral()
    }
    dependencies {
        // Kotlin 2.4 nécessite une version de R8 plus récente que celle fournie par AGP 8.10.
        classpath("com.android.tools:r8:9.1.57")
        classpath("com.android.tools.build:gradle:8.10.1")
        classpath("org.jetbrains.kotlin:kotlin-gradle-plugin:2.4.21")
        classpath(platform("io.netty:netty-bom:4.1.142.Final"))
        constraints {
            classpath("com.google.guava:guava:33.7.2-jre")
            classpath("org.apache.commons:commons-compress:1.28.0")
            classpath("org.bitbucket.b_c:jose4j:0.9.7")
            classpath("org.jdom:jdom2:2.0.6.1")
            classpath("org.bouncycastle:bcpkix-jdk18on:1.87")
            classpath("org.bouncycastle:bcprov-jdk18on:1.87")
        }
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
val qrttHash = "38a9ff66d0b2ee26c4e5f5561f3179e36cbc1216f1c094e083b4783006d7ac55"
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
            include("*/libqrtt_vad.so", "*/libqrtt_letters.so")
            into(qrttRoot)
        }
    }
}
