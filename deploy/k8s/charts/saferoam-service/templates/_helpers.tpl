{{- define "saferoam.fullname" -}}
{{- .Values.serviceName | trunc 63 | trimSuffix "-" -}}
{{- end -}}

{{- define "saferoam.labels" -}}
app.kubernetes.io/name: {{ include "saferoam.fullname" . }}
app.kubernetes.io/part-of: saferoam
app.kubernetes.io/managed-by: {{ .Release.Service }}
saferoam.app/domain: {{ .Values.domain }}
{{- end -}}

{{- define "saferoam.selectorLabels" -}}
app.kubernetes.io/name: {{ include "saferoam.fullname" . }}
{{- end -}}

{{- define "saferoam.imageRef" -}}
{{- if .Values.image.digest -}}
{{ .Values.image.repository }}@{{ .Values.image.digest }}
{{- else -}}
{{ .Values.image.repository }}:{{ .Values.image.tag }}
{{- end -}}
{{- end -}}
