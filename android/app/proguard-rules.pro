# Regole R8 per Palestra Android

# Mantieni il ponte WebView JS -> nativo
-keepclassmembers class app.palestra.coach.NativeBridge {
    @android.webkit.JavascriptInterface <methods>;
}
-keepattributes JavascriptInterface

# Mantieni info utili negli stack trace
-keepattributes SourceFile,LineNumberTable

# ProgressStyle è API 36. apply() è marcato DoNotInline: se R8 lo copia in RestNotifier,
# il verifier risolve Notification.ProgressStyle anche sui telefoni più vecchi.
-keep class app.palestra.coach.CountdownBars { *; }
