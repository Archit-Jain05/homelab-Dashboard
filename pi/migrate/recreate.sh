#!/usr/bin/env bash
# Recreate one compose project from /opt/stacks, check it, and roll back to the old CasaOS file if the check fails.
# Usage (root): recreate.sh <project>
set -u
p=$1; new=/opt/stacks/$p/compose.yaml; old=/var/lib/casaos/apps/$p/docker-compose.yml
names=$(docker ps -a --filter label=com.docker.compose.project="$p" --format '{{.Names}}' | sort)
mounts() { for c in $names; do echo "$c $(docker inspect "$c" --format '{{range .Mounts}}{{.Source}}>{{.Destination}} {{end}}' | tr ' ' '\n' | sort | tr '\n' ' ')"; done; }
healthy() {  # every container running, none restarting, healthchecks passing, within 6 minutes
    local i c s h bad
    for i in $(seq 1 72); do
        bad=0
        for c in $names; do
            read -r s h <<<"$(docker inspect "$c" --format '{{.State.Status}} {{if .State.Health}}{{.State.Health.Status}}{{else}}none{{end}}' 2>/dev/null)"
            [[ $s == running && ($h == healthy || $h == none) ]] || bad=1
        done
        if ((!bad)); then
            local before after
            before=$(docker inspect $names --format '{{.RestartCount}} {{.State.StartedAt}}'); sleep 75
            after=$(docker inspect $names --format '{{.RestartCount}} {{.State.StartedAt}}')
            [[ $before == "$after" ]] || { echo "containers restarted during the 75 s watch"; return 1; }
            if [[ $p == tailscale ]]; then
                ts=$(ip -4 -o addr show tailscale0 | awk '{print $4}' | cut -d/ -f1)
                [[ -n $ts ]] && docker exec tailscale tailscale status 2>/dev/null | grep -qF "$ts" || { echo "tailscale is not logged in on its address"; return 1; }
            fi
            return 0
        fi
        sleep 5
    done
    return 1
}
before=$(mounts)
echo "$(date '+%T') recreating $p: $(echo $names)"
(cd /opt/stacks/"$p" && docker compose -f "$new" up -d --force-recreate --pull never 2>&1 | tail -4)
if healthy && [[ "$(mounts)" == "$before" ]]; then
    echo "$(date '+%T') OK $p: healthy, same data mounts, file $(docker inspect $(echo $names | awk '{print $1}') --format '{{index .Config.Labels "com.docker.compose.project.config_files"}}')"
    exit 0
fi
echo "$(date '+%T') FAILED $p, rolling back to the old file"
diff <(echo "$before") <(mounts)
AppID=$p TZ=Asia/Kolkata docker compose -f "$old" up -d --force-recreate --pull never 2>&1 | tail -4
healthy && echo "rolled back: healthy" || echo "ROLLBACK ALSO UNHEALTHY: docker ps -a, docker logs"
exit 1
