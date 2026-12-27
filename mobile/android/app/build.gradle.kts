import java.util.Properties

plugins {
    id("com.android.application")
    // The Flutter Gradle Plugin must be applied after the Android and Kotlin Gradle plugins.
    id("dev.flutter.flutter-gradle-plugin")
}

val signingFile = System.getenv("JOURNAL_SIGNING_PROPERTIES")?.takeIf { it.isNotBlank() }?.let { file(it) }
val signing = Properties()
if (signingFile != null) {
    require(signingFile.isFile) { "Check JOURNAL_SIGNING_PROPERTIES" }
    signingFile.inputStream().use { signing.load(it) }
    for (key in listOf("storeFile", "storePassword", "keyAlias", "keyPassword")) {
        require(!signing.getProperty(key).isNullOrBlank()) { "Missing Android signing property: $key" }
    }
}

val journalApplicationId = System.getenv("JOURNAL_ANDROID_APPLICATION_ID")
    ?.takeIf { it.isNotBlank() }
if (journalApplicationId != null) {
    require(Regex("[A-Za-z][A-Za-z0-9_]*(\\.[A-Za-z][A-Za-z0-9_]*)+").matches(journalApplicationId)) {
        "Check JOURNAL_ANDROID_APPLICATION_ID"
    }
}

// Keep the exact launcher component of an installed package without naming it in tracked source.
abstract class GenerateJournalLauncher : DefaultTask() {
    @get:Input
    abstract val packageName: Property<String>

    @get:OutputDirectory
    abstract val outputDirectory: DirectoryProperty

    @TaskAction
    fun writeActivity() {
        val name = packageName.get()
        val directory = outputDirectory.get().asFile
        check(directory.deleteRecursively()) { "Could not clear generated Android launcher sources" }
        val activity = directory.resolve(name.replace('.', '/') + "/MainActivity.java")
        activity.parentFile.mkdirs()
        activity.writeText(
            """
            package $name;

            public final class MainActivity extends org.calendarjournal.android.JournalActivity {}
            """.trimIndent() + "\n",
        )
    }
}

androidComponents {
    onVariants { variant ->
        val name = variant.name.replaceFirstChar { it.uppercaseChar() }
        val launcher = tasks.register<GenerateJournalLauncher>("generate${name}JournalLauncher") {
            packageName.set(variant.applicationId)
            outputDirectory.set(layout.buildDirectory.dir("generated/journalLauncher/${variant.name}"))
        }
        variant.sources.java?.addGeneratedSourceDirectory(launcher, GenerateJournalLauncher::outputDirectory)
    }
}

// Package the current player even for trips saved by earlier server versions.
val playerAssets = layout.buildDirectory.dir("generated/tripAssets")
val generateTripMap = tasks.register<Exec>("generateTripMap") {
    val root = file("../../..")
    val target = playerAssets.get().file("trip-map.html").asFile
    workingDir(root)
    inputs.files(root.resolve("scripts/build-map.ts"), root.resolve("package-lock.json"))
    inputs.files(listOf("map.html", "map.ts", "style.css").map { root.resolve("gpx/map/$it") })
    outputs.file(target)
    doFirst { target.parentFile.mkdirs() }
    commandLine("node", "scripts/build-map.ts", target.absolutePath)
}

android {
    sourceSets["main"].assets.srcDir(playerAssets.get().asFile)
    signingConfigs {
        create("journal") {
            if (signingFile != null) {
                storeFile = file(signing.getProperty("storeFile"))
                storePassword = signing.getProperty("storePassword")
                keyAlias = signing.getProperty("keyAlias")
                keyPassword = signing.getProperty("keyPassword")
            }
        }
    }
    // Flutter reads the literal defaults before the first APK is built.
    namespace = "org.calendarjournal.app"
    compileSdk = flutter.compileSdkVersion
    ndkVersion = flutter.ndkVersion

    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }

    defaultConfig {
        applicationId = "org.calendarjournal.app"
        // You can update the following values to match your application needs.
        // For more information, see: https://flutter.dev/to/review-gradle-config.
        minSdk = flutter.minSdkVersion
        targetSdk = flutter.targetSdkVersion
        // Uses the version code from pubspec.yaml. When using split APKs, 1000 * ABI_VERSION
        // is added automatically by Flutter. (https://developer.android.com/studio/build/configure-apk-splits#configure-APK-versions)
        // You can force using the value of versionCode by specifying the `-P force-version-code-ignoring-abi=true`
        // flag during build.
        versionCode = flutter.versionCode
        versionName = flutter.versionName
    }

    if (journalApplicationId != null) {
        namespace = journalApplicationId
        defaultConfig.applicationId = journalApplicationId
    }

    buildTypes {
        release {
            signingConfig = signingConfigs.getByName("journal")
        }
    }
}

kotlin {
    compilerOptions {
        jvmTarget = org.jetbrains.kotlin.gradle.dsl.JvmTarget.JVM_17
    }
}

flutter {
    source = "../.."
}

tasks.named("preBuild") { dependsOn(generateTripMap) }
