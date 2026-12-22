package ai.learnharness.android;

import android.security.keystore.KeyGenParameterSpec;
import android.security.keystore.KeyProperties;
import java.io.File;
import java.nio.file.Files;
import java.nio.file.StandardCopyOption;
import java.security.KeyStore;
import java.security.SecureRandom;
import java.util.Arrays;
import javax.crypto.Cipher;
import javax.crypto.KeyGenerator;
import javax.crypto.SecretKey;
import javax.crypto.spec.GCMParameterSpec;

/** Wrap the Node credential key with a non-exportable app-specific Android key. */
final class CredentialKey {
    private static final String ALIAS = "learnharness.chatgpt.v1";

    static byte[] load(File profile) throws Exception {
        File wrapped = new File(profile, "chatgpt-key.v1");
        KeyStore store = KeyStore.getInstance("AndroidKeyStore");
        store.load(null);
        Cipher cipher = Cipher.getInstance("AES/GCM/NoPadding");
        if (wrapped.exists()) {
            byte[] data = Files.readAllBytes(wrapped.toPath());
            if (data.length != 60) throw new java.io.IOException("Invalid credential key file");
            cipher.init(Cipher.DECRYPT_MODE, store.getKey(ALIAS, null),
                    new GCMParameterSpec(128, Arrays.copyOf(data, 12)));
            return cipher.doFinal(data, 12, data.length - 12);
        }
        if (new File(profile, "chatgpt-credentials.json").exists())
            throw new java.io.IOException("Credential key missing. Restore your learning backup in a fresh installation.");
        KeyGenerator generator = KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, "AndroidKeyStore");
        generator.init(new KeyGenParameterSpec.Builder(ALIAS,
                KeyProperties.PURPOSE_ENCRYPT | KeyProperties.PURPOSE_DECRYPT)
                .setBlockModes(KeyProperties.BLOCK_MODE_GCM)
                .setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE).setKeySize(256).build());
        SecretKey key = generator.generateKey();
        cipher.init(Cipher.ENCRYPT_MODE, key);
        byte[] raw = new byte[32];
        new SecureRandom().nextBytes(raw);
        byte[] iv = cipher.getIV();
        if (iv.length != 12) throw new java.io.IOException("Unexpected credential IV length");
        byte[] data = Arrays.copyOf(iv, 60);
        System.arraycopy(cipher.doFinal(raw), 0, data, 12, 48);
        File tmp = new File(profile, "chatgpt-key.tmp");
        Files.write(tmp.toPath(), data);
        Files.move(tmp.toPath(), wrapped.toPath(), StandardCopyOption.ATOMIC_MOVE);
        return raw;
    }
}
