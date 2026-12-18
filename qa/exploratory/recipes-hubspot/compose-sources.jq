# Only the image keys for these exact fixture services may enter the overlay.
def source($name; $image):
  if ($name == "postgres" or $name == "secrets-init") and
     $image == "postgres:19.0-trixie@sha256:4ea94de574c17f0372722806c949757050fbb1cd7648410fe45d6bba275cc00e"
  then "public.ecr.aws/docker/library/" + $image
  elif $name == "fixture" and
       $image == "node:22-bookworm-slim@sha256:e9f565d32859f0cbfb52125eafe8be39390f24dac302dc3cdf566e8ba3ab21ee"
  then "public.ecr.aws/docker/library/" + $image
  elif ($name == "object-store" or $name == "object-store-init") and
       $image == "chrislusf/seaweedfs:4.55@sha256:7ca46aeae2f223b37e5d91593c17ab37738eec6df6ab69b48a0487f7643342b9"
  then "mirror.gcr.io/" + $image
  else empty end;

{services: (.services | with_entries(.value = {image: source(.key; .value.image)}))}
