# Only the image keys for these exact fixture services may enter the overlay.
def source($name; $image):
  if ($name == "postgres" or $name == "secrets-init") and
     $image == "postgres:19.0-trixie@sha256:4ea94de574c17f0372722806c949757050fbb1cd7648410fe45d6bba275cc00e"
  then "public.ecr.aws/docker/library/" + $image
  elif $name == "fixture" and
       $image == "node:22-bookworm-slim@sha256:e9f565d32859f0cbfb52125eafe8be39390f24dac302dc3cdf566e8ba3ab21ee"
  then "public.ecr.aws/docker/library/" + $image
  elif ($name == "object-store" or $name == "object-store-init") and
       $image == "chrislusf/seaweedfs:4.58@sha256:f26673b1a6c7545d8b68f70513ebe07b71d2c5d1173357039e5b679bcb5ea168"
  then "mirror.gcr.io/" + $image
  else empty end;

{services: (.services | with_entries(.value = {image: source(.key; .value.image)}))}
