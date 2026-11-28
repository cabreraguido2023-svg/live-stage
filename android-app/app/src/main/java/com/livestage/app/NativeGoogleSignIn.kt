package com.livestage.app

import android.app.Activity
import androidx.credentials.CredentialManager
import androidx.credentials.CustomCredential
import androidx.credentials.GetCredentialRequest
import androidx.credentials.exceptions.GetCredentialCancellationException
import androidx.credentials.exceptions.GetCredentialException
import androidx.credentials.exceptions.NoCredentialException
import com.google.android.libraries.identity.googleid.GetGoogleIdOption
import com.google.android.libraries.identity.googleid.GetSignInWithGoogleOption
import com.google.android.libraries.identity.googleid.GoogleIdTokenCredential
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.cancel
import kotlinx.coroutines.launch

/**
 * Native Android Google Sign-In picker floating right over Live Stage (Credential Manager).
 * Returns the Google OAuth idToken directly to WebView Firebase Auth (signInWithCredential).
 */
class NativeGoogleSignIn(
    private val activity: Activity,
    private val onToken: (idToken: String) -> Unit,
    private val onError: (msg: String) -> Unit
) {
    companion object {
        const val WEB_CLIENT_ID = "715680114318-lrds75m04nknqvcr0gg0cfqipsc4lcdt.apps.googleusercontent.com"
    }

    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.Main)

    fun signIn() {
        val cm = CredentialManager.create(activity)
        scope.launch {
            try {
                // Primary: Explicit "Elegir una cuenta" Google dialog directly over the app
                val explicitOpt = GetSignInWithGoogleOption.Builder(WEB_CLIENT_ID).build()
                val req = GetCredentialRequest.Builder()
                    .addCredentialOption(explicitOpt)
                    .build()
                val res = cm.getCredential(context = activity, request = req)
                handleCredential(res.credential)
            } catch (e: GetCredentialCancellationException) {
                onError("Inicio de sesión cancelado")
            } catch (e: NoCredentialException) {
                // Fallback: GetGoogleIdOption showing all Google accounts on device
                try {
                    val opt = GetGoogleIdOption.Builder()
                        .setFilterByAuthorizedAccounts(false)
                        .setServerClientId(WEB_CLIENT_ID)
                        .setAutoSelectEnabled(false)
                        .build()
                    val req = GetCredentialRequest.Builder()
                        .addCredentialOption(opt)
                        .build()
                    val res = cm.getCredential(context = activity, request = req)
                    handleCredential(res.credential)
                } catch (e2: GetCredentialCancellationException) {
                    onError("Inicio de sesión cancelado")
                } catch (e2: Exception) {
                    onError(friendlyMsg(e2))
                }
            } catch (e: GetCredentialException) {
                onError(friendlyMsg(e))
            } catch (e: Exception) {
                onError(friendlyMsg(e))
            }
        }
    }

    private fun handleCredential(cred: androidx.credentials.Credential) {
        if (cred is CustomCredential && cred.type == GoogleIdTokenCredential.TYPE_GOOGLE_ID_TOKEN_CREDENTIAL) {
            val gCred = GoogleIdTokenCredential.createFrom(cred.data)
            val idTok = gCred.idToken
            if (idTok.isNotBlank()) {
                onToken(idTok)
            } else {
                onError("Google no devolvió token de sesión")
            }
        } else {
            onError("Tipo de credencial no compatible (${cred.type})")
        }
    }

    private fun friendlyMsg(e: Exception): String {
        val raw = (e.message ?: "").trim()
        val low = raw.lowercase()
        return when {
            low.contains("developer_error") || low.contains("10:") || low.contains("28444") ->
                "Falta registrar la huella SHA-1 de Live Stage en Firebase Console → Configuración → App Android (com.livestage.app)."
            low.contains("no credential") ->
                "No se encontraron cuentas de Google configuradas en este teléfono."
            low.contains("network") ->
                "Sin conexión a internet para verificar la cuenta de Google."
            raw.isNotEmpty() -> raw
            else -> "No se pudo abrir el selector de cuentas de Google"
        }
    }

    fun release() {
        scope.cancel()
    }
}
