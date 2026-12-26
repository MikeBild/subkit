FROM docker.io/oven/bun:1.4.5-debian@sha256:3dddea58e1f8f2240eca906b023fedb944f9a8352515a35309fd0c879fe00aaa AS bun

FROM docker.io/library/postgres:19.0-trixie@sha256:4ea94de574c17f0372722806c949757050fbb1cd7648410fe45d6bba275cc00e
COPY --from=bun /usr/local/bin/bun /usr/local/bin/bun
COPY backup.ts restore.ts /opt/subkit-backup/
USER postgres
WORKDIR /tmp
EXPOSE 8080
CMD ["bun", "/opt/subkit-backup/backup.ts", "--daemon"]
