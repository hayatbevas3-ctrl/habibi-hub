# Add project specific ProGuard rules here.
# You can control the set of applied configuration files using the
# proguardFiles setting in build.gradle.
#
# For more details, see
#   http://developer.android.com/guide/developing/tools/proguard.html

-keepattributes *Annotation*,Signature,InnerClasses,EnclosingMethod

-keepclassmembers class * {
   @android.webkit.JavascriptInterface <methods>;
}

-keepclassmembers class com.base6972dcae305936a313eddb67.app.MainActivity$AndroidAudioBridge {
   public *;
}

-keep class com.base6972dcae305936a313eddb67.app.SanctuaryAlarmReceiver { *; }
-keep class com.base6972dcae305936a313eddb67.app.SanctuaryBootReceiver { *; }
-keep class com.base6972dcae305936a313eddb67.app.SanctuaryAdhanService { *; }

-keep class com.google.android.gms.auth.** { *; }
-keep class com.google.android.gms.common.** { *; }
-dontwarn com.google.android.gms.**

-keep class org.maplibre.** { *; }
-keep class io.capawesome.capacitorjs.plugins.maplibre.** { *; }
-dontwarn org.maplibre.**

# Uncomment this to preserve the line number information for
# debugging stack traces.
#-keepattributes SourceFile,LineNumberTable

# If you keep the line number information, uncomment this to
# hide the original source file name.
#-renamesourcefileattribute SourceFile
