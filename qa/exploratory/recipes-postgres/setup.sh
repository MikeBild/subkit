# Sourced by the signed native runner after its private application DB starts.
merchant_container="$project-merchant"
merchant_image=$("${compose[@]}" config --format json | jq -er '.services.postgres.image')
export POSTGRES_PASSWORD=$(openssl rand -hex 20)
docker run -d --name "$merchant_container" --label "com.docker.compose.project=$project-merchant" \
  --publish 127.0.0.1::5432 --env POSTGRES_PASSWORD --env POSTGRES_DB=merchant_qa \
  --env PGDATA=/merchant-data --tmpfs /merchant-data "$merchant_image" > /dev/null
for _ in $(seq 1 40); do
  if docker exec "$merchant_container" pg_isready -h 127.0.0.1 -U postgres -d merchant_qa >/dev/null 2>&1; then break; fi
  sleep 1
done
docker exec -i "$merchant_container" psql -X -q -v ON_ERROR_STOP=1 -U postgres -d merchant_qa \
  <"$root/qa/exploratory/recipes-postgres/seed.sql"
export QA_MERCHANT_CONTAINER="$merchant_container"
merchant_port=$(docker port "$merchant_container" 5432/tcp | cut -d: -f2)
merchant_password=$(openssl rand -hex 24)
printf "ALTER ROLE qa_writer PASSWORD '%s';\nALTER ROLE qa_reader PASSWORD '%s';\n" "$merchant_password" "$merchant_password" |
  docker exec -i "$merchant_container" psql -X -q -v ON_ERROR_STOP=1 -U postgres -d merchant_qa
export QA_WRITER_DSN="postgres://qa_writer:$merchant_password@127.0.0.1:$merchant_port/merchant_qa"
export QA_READER_DSN="postgres://qa_reader:$merchant_password@127.0.0.1:$merchant_port/merchant_qa"
unset POSTGRES_PASSWORD merchant_password
