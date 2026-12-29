import java.nio.ByteBuffer
import java.nio.ByteOrder

import org.jetbrains.kotlin.gradle.dsl.JvmTarget

plugins {
    id("com.android.dynamic-feature")
    id("org.jetbrains.kotlin.android")
}

val nativeRoot = rootProject.extra["qrttRoot"] as File
kotlin {
    compilerOptions {
        jvmTarget = JvmTarget.JVM_1_8
    }
}

android {
    namespace = "com.qurancaption.recitation"
    compileSdk = 36
    defaultConfig { minSdk = 24 }
    // Les variantes doivent correspondre à celles de RustPlugin dans le module de base.
    flavorDimensions += "abi"
    productFlavors {
        for (arch in listOf("universal", "arm64", "x86_64")) {
            create(arch) { dimension = "abi" }
        }
    }
    // FFmpegKit fournit déjà le runtime C++ dans le module de base.
    packaging.jniLibs.excludes += "**/libc++_shared.so"
    sourceSets.getByName("main").jniLibs.srcDir(nativeRoot)
    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_1_8
        targetCompatibility = JavaVersion.VERSION_1_8
    }
}

// Les binaires Flutter amont ont encore des segments PT_LOAD alignés sur 4 Kio.
tasks.register("verifyQrtt") {
    dependsOn(":prepareQrtt")
    inputs.dir(nativeRoot)
    doLast {
        for (abi in listOf("arm64-v8a", "x86_64")) {
            for (lib in listOf("libqrtt_vad.so", "libqrtt_letters.so")) {
                val elf = ByteBuffer.wrap(nativeRoot.resolve("$abi/$lib").readBytes()).order(ByteOrder.LITTLE_ENDIAN)
                require(elf.getInt(0) == 0x464c457f && elf.get(4).toInt() == 2)
                val headers = elf.getLong(32).toInt()
                for (i in 0 until elf.getShort(56).toInt()) {
                    val pos = headers + i * elf.getShort(54).toInt()
                    if (elf.getInt(pos) == 1) require(elf.getLong(pos + 48) >= 16384) { "$abi: QRTT needs 16 KiB alignment" }
                }
            }
        }
    }
}
tasks.named("preBuild").configure { dependsOn("verifyQrtt") }

dependencies {
    implementation(project(":app"))
    implementation("net.java.dev.jna:jna:5.17.0@aar")
    implementation("com.microsoft.onnxruntime:onnxruntime-android:1.24.3")
}
