package ai.learnharness.android;

import java.io.*;
import java.util.*;

final class AttachmentStore implements AutoCloseable {
    private final File root;
    private final List<File> files = new ArrayList<>();
    private long remaining;
    private boolean committed;

    AttachmentStore(File directory, long budget) throws IOException {
        if (!directory.isDirectory() && !directory.mkdirs()) throw new IOException();
        root = directory.getCanonicalFile();
        remaining = budget;
    }

    static String safeName(String name) {
        String clean = name == null ? "" : name.replaceAll("[^\\p{L}\\p{M}\\p{N} ._()-]", "_")
                .trim().replaceFirst("^[. ]+", "");
        if (clean.isEmpty()) return "document";
        int length = clean.codePointCount(0, clean.length());
        return length <= 60 ? clean : "file-" + clean.substring(clean.offsetByCodePoints(0, length - 56));
    }

    void add(String name, InputStream input) throws IOException {
        if (input == null || committed || files.size() >= 10) throw new IOException();
        File dir = new File(root, UUID.randomUUID().toString());
        if (!dir.mkdir()) throw new IOException();
        File file = new File(dir, safeName(name));
        files.add(file);
        try (OutputStream out = new FileOutputStream(file)) {
            byte[] buffer = new byte[65536];
            int n;
            while ((n = input.read(buffer)) != -1) {
                if (n > remaining) throw new IOException("Attachment limit exceeded");
                remaining -= n;
                out.write(buffer, 0, n);
            }
        }
    }

    List<String> finish() {
        List<String> paths = new ArrayList<>();
        for (File file : files) paths.add(file.getAbsolutePath());
        committed = true;
        return paths;
    }

    @Override public void close() {
        if (!committed) for (File file : files) {
            file.delete();
            file.getParentFile().delete();
        }
    }
}
