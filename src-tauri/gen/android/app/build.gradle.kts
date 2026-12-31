import java.util.Properties
import java.io.FileInputStream

import org.jetbrains.kotlin.gradle.dsl.JvmTarget

plugins {
    id("com.android.application")
    id("org.jetbrains.kotlin.android")
    id("rust")
}

val tauriProperties = Properties().apply {
    val propFile = file("tauri.properties")
    if (propFile.exists()) {
        propFile.inputStream().use { load(it) }
    }
}

val keystorePropertiesFile = rootProject.file("keystore.properties")
val keystoreProperties = Properties().apply {
    if (keystorePropertiesFile.exists()) {
        load(FileInputStream(keystorePropertiesFile))
    }
}

val qrttDev = providers.gradleProperty("qrttDev").orNull == "true"
val qrttPlay = findProject(":recitation") != null

kotlin {
    compilerOptions {
        jvmTarget = JvmTarget.JVM_1_8
    }
}

android {
    compileSdk = 36
    namespace = "com.qurancaption"
    if (qrttDev) {
        sourceSets["debug"].apply {
            java.srcDir("../recitation/src/main/java")
            jniLibs.srcDir(rootProject.extra["qrttRoot"] as File)
        }
    } else if (qrttPlay) dynamicFeatures += setOf(":recitation")
    sourceSets.getByName("main") {
        jniLibs.srcDir("../../../android-binaries")
    }
    defaultConfig {
        manifestPlaceholders["recitationEnabled"] = qrttPlay.toString()
        manifestPlaceholders["recitationBundled"] = qrttDev.toString()
        manifestPlaceholders["usesCleartextTraffic"] = "false"
        applicationId = "com.qurancaption"
        minSdk = 24
        targetSdk = 36
        versionCode = tauriProperties.getProperty("tauri.android.versionCode", "1").toInt()
        versionName = tauriProperties.getProperty("tauri.android.versionName", "1.0")
    }
    signingConfigs {
        if (keystorePropertiesFile.exists()) {
            create("release") {
                keyAlias = keystoreProperties["keyAlias"] as String
                keyPassword = keystoreProperties["keyPassword"] as String
                storeFile = file(keystoreProperties["storeFile"] as String)
                storePassword = keystoreProperties["storePassword"] as String
            }
        }
    }
    buildTypes {
        getByName("debug") {
            if (qrttDev) {
                manifestPlaceholders["recitationEnabled"] = "true"
            }
            manifestPlaceholders["usesCleartextTraffic"] = "true"
            isDebuggable = true
            isJniDebuggable = true
            isMinifyEnabled = false
            packaging {
                jniLibs.useLegacyPackaging = true
                jniLibs.keepDebugSymbols.add("*/arm64-v8a/*.so")
                jniLibs.keepDebugSymbols.add("*/armeabi-v7a/*.so")
                jniLibs.keepDebugSymbols.add("*/x86/*.so")
                jniLibs.keepDebugSymbols.add("*/x86_64/*.so")
            }
        }
        getByName("release") {
            if (keystorePropertiesFile.exists()) {
                signingConfig = signingConfigs.getByName("release")
            }
            isMinifyEnabled = true
            ndk {
                debugSymbolLevel = "SYMBOL_TABLE"
            }
            packaging {
                // Keep native libraries compressed/extracted. Quran Caption executes native media
                // binaries at runtime, and this keeps their filesystem behavior unchanged.
                jniLibs.useLegacyPackaging = true
                jniLibs.keepDebugSymbols.add("*/libffmpeg_exec.so")
                jniLibs.keepDebugSymbols.add("*/libffprobe_exec.so")
            }
            proguardFiles(
                *fileTree(".") { include("**/*.pro") }
                    .plus(getDefaultProguardFile("proguard-android-optimize.txt"))
                    .toList().toTypedArray()
            )
        }
    }
    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_1_8
        targetCompatibility = JavaVersion.VERSION_1_8
    }
    buildFeatures {
        buildConfig = true
    }
}

rust {
    rootDirRel = "../../../"
}

dependencies {
    implementation(platform("com.fasterxml.jackson:jackson-bom:2.21.7"))
    implementation("com.fasterxml.jackson.core:jackson-databind")
    constraints {
        implementation("com.google.guava:guava:33.7.2-android")
    }
    if (qrttDev) {
        tasks.named("preBuild").configure { dependsOn(":prepareQrtt") }
        debugImplementation("net.java.dev.jna:jna:5.17.0@aar")
        debugImplementation("com.microsoft.onnxruntime:onnxruntime-android:1.24.3")
    }
    implementation("dev.ffmpegkit-maintained:ffmpeg-kit-full:8.1.7")
    implementation("com.arthenica:smart-exception-java:0.2.1")
    implementation("androidx.media3:media3-exoplayer:1.4.1")
    implementation("androidx.webkit:webkit:1.6.1")
    implementation("com.google.android.play:feature-delivery:2.1.0")
    implementation("com.google.android.play:app-update:2.1.0")
    implementation("androidx.appcompat:appcompat:1.6.1")
    implementation("com.google.android.material:material:1.8.0")
    testImplementation("junit:junit:4.13.2")
    androidTestImplementation("androidx.test.ext:junit:1.1.4")
    androidTestImplementation("androidx.test.espresso:espresso-core:3.5.0")
}

apply(from = "tauri.build.gradle.kts")
