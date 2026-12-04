# Regole R8 per Palestra Android

# Mantieni il ponte WebView JS -> nativo
-keepclassmembers class app.palestra.coach.NativeBridge {
    @android.webkit.JavascriptInterface <methods>;
}
-keepattributes JavascriptInterface

# Mantieni info utili negli stack trace
-keepattributes SourceFile,LineNumberTable
